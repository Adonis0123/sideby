// Claude Code's Live Sessions (spec §3.32): one `<dir>/sessions/<pid>.json` per running session, written by Claude
// Code itself (tried with Claude Code 2.1.304 on 2026-10-20). A file whose process is gone, or whose pid now belongs
// to another process (`procStart` differs), is skipped and left in place.
import { readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { statOrNull } from '../../core/fs-safe.ts'
import type { LiveSessionStatus } from '../../core/live-sessions.ts'
import { isoOf } from '../../core/live-sessions-procs.ts'
import type { LiveSessionReader, RawLiveSession } from '../live-sessions.ts'
import { claudeProjectDirName } from './layout.ts'
import {
  readSessionRecord,
  recordRunsOn,
  recordStart,
  type SessionRecord,
  tailLinesWith,
} from './session-files.ts'

const PID_FILE = /^(\d+)\.json$/

/** Claude Code's `status`: `busy` and `shell` run, `idle` waits for a prompt, a blocked one waits for the user. */
export function claudeStatus(s: unknown): LiveSessionStatus {
  if (typeof s !== 'string') return 'unknown'
  if (s === 'busy' || s === 'shell') return 'busy'
  if (s === 'idle') return 'idle'
  if (/blocked|wait|permission|input|approv/i.test(s)) return 'needs-you'
  return 'unknown'
}

/**
 * Where Claude Code says a session was started from (Started From, spec §3.32): its record's `entrypoint`, which the
 * launcher sets through `CLAUDE_CODE_ENTRYPOINT`, so it is any text (seen with Claude Code 2.1.325 on 2026-11-15:
 * `cli`, `orca`, `claude-desktop`, `sdk-cli`). A plain terminal (`cli`, or none) gives undefined; every `sdk-*` is a
 * script; anything else keeps only letters, digits and `._-`, at most 24 characters.
 */
export function claudeStartedFrom(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const raw = v.trim()
  if (!raw || raw === 'cli') return undefined
  if (raw.startsWith('sdk-')) return 'script'
  return raw.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24) || undefined
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

/** The transcript Claude Code writes for a session: `projects/<cwd with every other character as ->/<id>.jsonl`. */
export const claudeTranscript = (dir: string, cwd: string, id: string): string =>
  join(dir, 'projects', claudeProjectDirName(cwd), `${id}.jsonl`)

const titleMemo = new Map<string, { sig: string; title: string | undefined }>()

/**
 * The title Claude Code gave the session itself (the one it shows as the terminal tab title): the last `ai-title`
 * record near the end of the transcript. Only lines of that type are parsed; nothing else of the conversation is read
 * into a result. Remembered until the file changes.
 */
export async function claudeAiTitle(transcript: string): Promise<string | undefined> {
  const st = await statOrNull(transcript)
  if (!st?.isFile()) return undefined
  const sig = `${st.size}:${st.mtimeMs}`
  const known = titleMemo.get(transcript)
  if (known?.sig === sig) return known.title
  let title: string | undefined
  const lines = await tailLinesWith(transcript, '"ai-title"')
  for (let i = lines.length - 1; i >= 0 && !title; i--) {
    try {
      const rec = JSON.parse(lines[i]!) as Record<string, unknown>
      if (rec.type === 'ai-title') title = str(rec.aiTitle)?.trim() || undefined
    } catch {
      // a line still being written
    }
  }
  titleMemo.set(transcript, { sig, title })
  return title
}

/**
 * A running session's transcript (when it is there) and the title sideby shows for it: a name the user gave (`/rename`,
 * `-n`), else Claude Code's own title, else a derived name (`<dir>-3f`), else the folder's name. Never throws.
 */
export async function claudeSessionTitle(
  accountDir: string,
  rec: SessionRecord,
  sessionId: string,
): Promise<{ title?: string; titleFromUser?: boolean; transcript?: string }> {
  const cwd = str(rec.cwd)
  const candidate = cwd ? claudeTranscript(accountDir, cwd, sessionId) : undefined
  const transcript = candidate && (await statOrNull(candidate).catch(() => null)) ? candidate : undefined
  const named = rec.nameSource !== 'derived' ? str(rec.name) : undefined
  const aiTitle = named || !transcript ? undefined : await claudeAiTitle(transcript).catch(() => undefined)
  const title = named ?? aiTitle ?? str(rec.name) ?? (cwd ? basename(cwd) : undefined)
  return {
    ...(title ? { title } : {}),
    ...(named ? { titleFromUser: true } : {}),
    ...(transcript ? { transcript } : {}),
  }
}

export const claudeLiveSessions: LiveSessionReader = {
  family: 'claude',
  async read(account, procs, problems) {
    const root = join(account.dir, 'sessions')
    let names: string[]
    try {
      names = await readdir(root)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
    const out: RawLiveSession[] = []
    for (const name of names) {
      const m = PID_FILE.exec(name)
      if (!m) continue
      const pid = Number(m[1])
      const proc = await procs.get(pid)
      if (!proc) continue
      const file = join(root, name)
      const rec = await readSessionRecord(file)
      if (!rec) {
        problems.push(
          `${account.ref}: could not read ${file}; it is skipped (Claude Code rewrites it as it runs)`,
        )
        continue
      }
      const sessionId = str(rec.sessionId)
      if (!sessionId) continue
      // The pid may have been reused since: `procStart` is when Claude Code's own process started (UTC). Without
      // a start time to compare, the file cannot be tied to this process, so it is left out.
      if (Number.isNaN(recordStart(rec))) {
        problems.push(
          `${account.ref}: ${file} has no start time sideby can read, so it cannot tell whether process ${pid} still runs that session and leaves it out; an update of Claude Code writes it again`,
        )
        continue
      }
      if (!recordRunsOn(rec, proc)) continue
      const cwd = str(rec.cwd)
      const { title, titleFromUser, transcript } = await claudeSessionTitle(account.dir, rec, sessionId)
      const startedFrom = claudeStartedFrom(rec.entrypoint)
      out.push({
        sessionId,
        ...(title ? { title } : {}),
        ...(titleFromUser ? { titleFromUser } : {}),
        status: claudeStatus(rec.status),
        ...(cwd ? { cwd } : {}),
        pid,
        ...(isoOf(num(rec.startedAt)) ? { startedAt: isoOf(num(rec.startedAt)) } : {}),
        ...(isoOf(num(rec.updatedAt) ?? num(rec.statusUpdatedAt))
          ? { updatedAt: isoOf(num(rec.updatedAt) ?? num(rec.statusUpdatedAt)) }
          : {}),
        guessed: false,
        ...(transcript ? { transcript } : {}),
        ...(startedFrom ? { startedFrom } : {}),
      })
    }
    return out
  },
}
