// The tab title of a running Host (spec §3.32, config `accountTitle`): `[cc002]` grows into the Session Label once
// the Account's Live Session for this Host process shows up. Runs only in the `sideby` process that started the
// Host, never in `statusline-tap` or `handoff-hook`.
import { basename, join } from 'node:path'
import { claudeSessionTitle, claudeTranscript } from '../families/claude/live-sessions.ts'
import { readSessionRecord, recordStart } from '../families/claude/session-files.ts'
import { codexSessionTitle } from '../families/codex/live-sessions.ts'
import { liveSessionReader } from '../families/live-sessions.ts'
import type { OrcaDeps } from '../panel/orca.ts'
import type { Account } from '../types.ts'
import { fileSignature } from './file-memo.ts'
import { lstatOrNull, statOrNull } from './fs-safe.ts'
import { type LiveTitleSource, pickDisplayTitle, stripControlChars } from './handoff-title.ts'
import { sessionLabel } from './live-sessions.ts'
import { type LiveSessionDeps, type ProcessInfo, processView, systemDeps } from './live-sessions-procs.ts'
import { orcaWorktreeName } from './orca-terminals.ts'
import { resolvePaths } from './paths.ts'

export const TITLE_EVERY_MS = 10_000
/** The first look comes sooner: Claude Code writes its session file as it starts. */
export const TITLE_FIRST_MS = 3_000
/** One check gives up after this long, so a slow `ps` or `lsof` never piles up behind the next one. */
export const TITLE_DEADLINE_MS = 8_000
/** How long the one question to Orca may take: less than the first look, so the first title is already the final one. */
export const ORCA_NAME_MS = 2_000

export interface TitleWatchOptions {
  account: Account
  /** The short name in the title (`SIDEBY_LABEL`), for example `cc002`. */
  accountLabel: string
  /** The Host process sideby started. */
  pid: number
  /** Writes one title; called only when it changes. */
  write(title: string): void
  deps?: LiveSessionDeps
  env?: Record<string, string | undefined>
  /**
   * Orca, only when the Host runs in an Orca terminal (ADR-0105): asked once, when the watch starts, for the name of
   * the worktree an orchestrator created for this task.
   */
  orca?: Pick<OrcaDeps, 'run'>
  /** Canonical task title carried across an Auto Handoff chain (ADR-0121). */
  handoffTitle?: string
  orcaMs?: number
  everyMs?: number
  firstMs?: number
  deadlineMs?: number
}

/** Whether `pid` is `root` or runs under it (a Host started through a wrapper script). */
function under(pid: number, root: number, procs: readonly ProcessInfo[]): boolean {
  const parent = new Map(procs.map((p) => [p.pid, p.ppid]))
  for (let p: number | undefined = pid, n = 0; p !== undefined && n < 64; p = parent.get(p), n++)
    if (p === root) return true
  return false
}

async function sessionTitleMatch(
  o: Pick<TitleWatchOptions, 'account' | 'accountLabel' | 'pid' | 'deps' | 'env' | 'handoffTitle'> & {
    worktreeName?: string
  },
  signal?: AbortSignal,
): Promise<
  { title: string; pid: number; sessionId: string; fallbackTitle?: string; cwd?: string } | undefined
> {
  const reader = liveSessionReader(o.account.family)
  if (!reader) return undefined
  const env = o.env ?? process.env
  const procs = processView(o.deps ?? systemDeps(env), signal)
  const list = await procs.list()
  const raw = await reader.read(o.account, procs, [], {
    stateDir: resolvePaths(env).stateDir,
    env,
    ...(o.deps?.orcaAgents ? { orcaAgents: o.deps.orcaAgents } : {}),
  })
  // A guess is not tied to a process: it may be another tab's session.
  const mine = raw.find((s) => !s.guessed && s.pid !== undefined && under(s.pid, o.pid, list))
  if (!mine || mine.pid === undefined) return undefined
  const title = pickDisplayTitle({
    title: mine.title,
    titleFrom: mine.titleFrom,
    worktreeTitle: o.worktreeName,
    chainTitle: o.handoffTitle,
  })
  const fallbackTitle = mine.cwd ? basename(mine.cwd) : mine.title
  return {
    title: stripControlChars(`[${sessionLabel(o.accountLabel, title, mine.sessionId)}]`),
    pid: mine.pid,
    sessionId: mine.sessionId,
    ...(fallbackTitle ? { fallbackTitle } : {}),
    ...(mine.cwd ? { cwd: mine.cwd } : {}),
  }
}

/**
 * The title for the Live Session of the Host process `pid`, or undefined while it has none. `worktreeName` (ADR-0105)
 * takes the place of the Host's own title, except a name the user gave the session.
 */
export async function sessionTitleOf(
  o: Pick<TitleWatchOptions, 'account' | 'accountLabel' | 'pid' | 'deps' | 'env' | 'handoffTitle'> & {
    worktreeName?: string
  },
  signal?: AbortSignal,
): Promise<string | undefined> {
  return (await sessionTitleMatch(o, signal))?.title
}

interface ClaudeTitleCache {
  pid: number
  sessionId: string
  sessionSig: string
  transcript?: string
  transcriptSig?: string
  titleFrom?: LiveTitleSource
  candidateTranscript?: string
  title: string
}

/**
 * WHY: `spawnHost` already owns the Claude child PID, so reading `<accountDir>/sessions/<pid>.json` by `stat` avoids
 * spawning `ps` over every process on the machine every 10 seconds across every running session.
 */
export async function claudeTitleDirect(
  accountDir: string,
  accountLabel: string,
  pid: number,
  worktreeName: string | undefined,
  prev?: ClaudeTitleCache,
  minStartedAt?: number,
  handoffTitle?: string,
): Promise<{ title: string; cache: ClaudeTitleCache } | undefined> {
  const file = join(accountDir, 'sessions', `${pid}.json`)
  const st = await statOrNull(file)
  if (!st?.isFile()) return undefined
  const sessionSig = fileSignature(st)
  if (prev && prev.pid === pid && prev.sessionSig === sessionSig) {
    const probe = prev.transcript ?? prev.candidateTranscript
    if (!probe) return { title: prev.title, cache: prev }
    const tst = await lstatOrNull(probe)
    const transcriptSig = tst && !tst.isSymbolicLink() && tst.isFile() ? fileSignature(tst) : undefined
    if (transcriptSig === prev.transcriptSig) return { title: prev.title, cache: prev }
  }
  const rec = await readSessionRecord(file)
  const sessionId = typeof rec?.sessionId === 'string' && rec.sessionId ? rec.sessionId : undefined
  if (!rec || !sessionId) return undefined
  const started = recordStart(rec)
  if (Number.isNaN(started) || (minStartedAt !== undefined && started < minStartedAt)) return undefined
  const {
    title: rawTitle,
    titleFrom,
    transcript,
    transcriptStat,
  } = await claudeSessionTitle(accountDir, rec, sessionId)
  const cwd = typeof rec.cwd === 'string' && rec.cwd ? rec.cwd : undefined
  const shown = pickDisplayTitle({
    title: rawTitle,
    titleFrom,
    worktreeTitle: worktreeName,
    chainTitle: handoffTitle,
  })
  const title = stripControlChars(`[${sessionLabel(accountLabel, shown, sessionId)}]`)
  const candidateTranscript = cwd ? claudeTranscript(accountDir, cwd, sessionId) : undefined
  // WHY: cache the pre-read transcript signature returned by claudeSessionTitle so an ai-title appended during or after the read is never masked on the next poll.
  const transcriptSig = transcriptStat?.isFile() ? fileSignature(transcriptStat) : undefined
  return {
    title,
    cache: {
      pid,
      sessionId,
      sessionSig,
      ...(transcript ? { transcript } : {}),
      ...(transcriptSig ? { transcriptSig } : {}),
      ...(titleFrom ? { titleFrom } : {}),
      ...(candidateTranscript ? { candidateTranscript } : {}),
      title,
    },
  }
}

export interface CodexTitleCache {
  pid: number
  sessionId: string
  fallbackTitle?: string
  cwd?: string
  dayDir: string
  dayDirSig?: string
  indexSig?: string
  /** WHY: bounded periodic re-verify catches `/resume` switches to existing older rollouts whose dayDir did not change. */
  verifiedAt: number
  title: string
}

export const CODEX_REVERIFY_MS = 120_000

function codexDayDir(accountDir: string, now = new Date()): string {
  const y = String(now.getFullYear())
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return join(accountDir, 'sessions', y, m, d)
}

async function codexStatSnap(
  accountDir: string,
  now = new Date(),
): Promise<{ dayDir: string; dayDirSig?: string; indexSig?: string }> {
  const dayDir = codexDayDir(accountDir, now)
  const [daySt, idxSt] = await Promise.all([
    statOrNull(dayDir),
    statOrNull(join(accountDir, 'session_index.jsonl')),
  ])
  return {
    dayDir,
    ...(daySt?.isDirectory() ? { dayDirSig: `${daySt.ino}:${daySt.mtimeMs}:${daySt.ctimeMs}` } : {}),
    ...(idxSt?.isFile() ? { indexSig: fileSignature(idxSt) } : {}),
  }
}

/**
 * WHY: once a Codex session is matched to its PID, checking `session_index.jsonl` and today's rollout folder by
 * `stat` avoids spawning `ps` and `lsof` every 10 s for the lifetime of the session; a new rollout file in today's
 * folder invalidates the cache so `/new` is caught on the next tick.
 */
export async function codexTitleDirect(
  accountDir: string,
  accountLabel: string,
  worktreeName: string | undefined,
  prev: CodexTitleCache,
  now = new Date(),
  handoffTitle?: string,
): Promise<{ title: string; cache: CodexTitleCache } | undefined> {
  if (now.getTime() - prev.verifiedAt >= CODEX_REVERIFY_MS || now.getTime() < prev.verifiedAt)
    return undefined
  const snap = await codexStatSnap(accountDir, now)
  if (snap.dayDir !== prev.dayDir || snap.dayDirSig !== prev.dayDirSig) return undefined
  if (snap.indexSig === prev.indexSig) return { title: prev.title, cache: prev }
  const named = snap.indexSig ? await codexSessionTitle(accountDir, prev.sessionId) : undefined
  const shown = pickDisplayTitle({
    title: named ?? prev.fallbackTitle,
    titleFrom: named ? 'host' : 'fallback',
    worktreeTitle: worktreeName,
    chainTitle: handoffTitle,
  })
  const title = stripControlChars(`[${sessionLabel(accountLabel, shown, prev.sessionId)}]`)
  // WHY: if session_index changed without altering this session's title, re-verify PID -> rollout in case the TUI switched via `/resume`.
  if (title === prev.title) return undefined
  return {
    title,
    cache: {
      ...prev,
      ...(snap.indexSig ? { indexSig: snap.indexSig } : { indexSig: undefined }),
      title,
    },
  }
}

/**
 * Checks every 10 s and writes the title only when it changes. Each check has a deadline, and the returned function
 * stops the timers and ends a check still running (its `ps` and `lsof`), so nothing keeps sideby alive after the Host.
 */
export function watchSessionTitle(o: TitleWatchOptions): () => void {
  let last: string | undefined
  let busy = false
  let stopped = false
  let current: AbortController | undefined
  let trackedPid = o.pid
  let claudeCache: ClaudeTitleCache | undefined
  let codexCache: CodexTitleCache | undefined
  // WHY: bind `handoffTitle` to the handed-over session id once matched so `/new` or `/resume` in the same Host
  // process never inherits the old task's title (ADR-0121).
  let handoffSessionId: string | undefined
  let activeHandoffTitle = o.handoffTitle
  const handoffFor = (sessionId: string): string | undefined => {
    if (!activeHandoffTitle) return undefined
    if (handoffSessionId === undefined) handoffSessionId = sessionId
    if (handoffSessionId === sessionId) return activeHandoffTitle
    activeHandoffTitle = undefined
    return undefined
  }
  // WHY: ignore stale `<pid>.json` left by an older crashed process that reused the same PID before this Host launched.
  const minStartedAt = Date.now() - 60_000
  const worktreeName: Promise<string | undefined> = o.orca
    ? Promise.race([
        orcaWorktreeName(o.orca, o.env ?? process.env),
        new Promise<undefined>((r) => setTimeout(() => r(undefined), o.orcaMs ?? ORCA_NAME_MS).unref()),
      ])
    : Promise.resolve(undefined)
  const check = async () => {
    if (busy || stopped) return
    busy = true
    const ctl = new AbortController()
    current = ctl
    const deadline = setTimeout(() => ctl.abort(), o.deadlineMs ?? TITLE_DEADLINE_MS)
    deadline.unref()
    try {
      const aborted = new Promise<never>((_, reject) =>
        ctl.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
      )
      aborted.catch(() => {})
      const name = await worktreeName
      let title: string | undefined
      if (o.account.family === 'claude' && !o.deps) {
        const direct = await Promise.race([
          claudeTitleDirect(
            o.account.dir,
            o.accountLabel,
            trackedPid,
            name,
            claudeCache,
            minStartedAt,
            activeHandoffTitle,
          ),
          aborted,
        ])
        if (direct) {
          const hadHandoff = Boolean(activeHandoffTitle)
          const bound = handoffFor(direct.cache.sessionId)
          if (hadHandoff && bound === undefined) {
            claudeCache = undefined
          } else {
            claudeCache = direct.cache
            title = direct.title
          }
        } else {
          claudeCache = undefined
        }
      }
      if (o.account.family === 'codex' && !o.deps && codexCache) {
        const direct = await Promise.race([
          codexTitleDirect(o.account.dir, o.accountLabel, name, codexCache, new Date(), activeHandoffTitle),
          aborted,
        ])
        if (direct) {
          handoffFor(direct.cache.sessionId)
          codexCache = direct.cache
          title = direct.title
        } else {
          codexCache = undefined
        }
      }
      if (title === undefined) {
        // WHY: snapshot Codex stat signatures before sessionTitleMatch so a concurrent rename or `/new` is never masked on the next tick.
        const preCodexSnap =
          o.account.family === 'codex' && !o.deps ? await codexStatSnap(o.account.dir) : undefined
        const matched = await Promise.race([
          sessionTitleMatch(
            {
              ...o,
              ...(activeHandoffTitle ? { handoffTitle: activeHandoffTitle } : { handoffTitle: undefined }),
              ...(name ? { worktreeName: name } : {}),
            },
            ctl.signal,
          ),
          aborted,
        ])
        if (matched) {
          const hadHandoff = Boolean(activeHandoffTitle)
          const bound = handoffFor(matched.sessionId)
          // WHY: if the process switched to a different session id (`/new` or `/resume`), re-resolve without handoffTitle.
          const resolved =
            hadHandoff && !bound
              ? await Promise.race([
                  sessionTitleMatch(
                    { ...o, handoffTitle: undefined, ...(name ? { worktreeName: name } : {}) },
                    ctl.signal,
                  ),
                  aborted,
                ])
              : matched
          if (resolved) {
            trackedPid = resolved.pid
            title = resolved.title
            if (preCodexSnap) {
              codexCache = {
                pid: resolved.pid,
                sessionId: resolved.sessionId,
                ...(resolved.fallbackTitle ? { fallbackTitle: resolved.fallbackTitle } : {}),
                ...(resolved.cwd ? { cwd: resolved.cwd } : {}),
                ...preCodexSnap,
                verifiedAt: Date.now(),
                title: resolved.title,
              }
            }
          }
        }
      }
      if (!stopped && !ctl.signal.aborted && title && title !== last) {
        last = title
        o.write(title)
      }
    } catch {
      // keep the title as it is; the next check tries again
    } finally {
      clearTimeout(deadline)
      if (current === ctl) current = undefined
      busy = false
    }
  }
  const first = setTimeout(check, o.firstMs ?? TITLE_FIRST_MS)
  const every = setInterval(check, o.everyMs ?? TITLE_EVERY_MS)
  first.unref()
  every.unref()
  return () => {
    stopped = true
    clearTimeout(first)
    clearInterval(every)
    current?.abort()
  }
}
