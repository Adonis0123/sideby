// Reading which session a Host command resumes, and whether an Account holds it (ADR-0007).
import { type Dirent, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isSessionId = (s: string | undefined): s is string => s !== undefined && SESSION_ID.test(s)

/** Arguments before the first `--`, the ones the Host reads as its own options. */
const options = (args: readonly string[]) => {
  const end = args.indexOf('--')
  return end === -1 ? args : args.slice(0, end)
}

/** The id after `--resume <id>`, `--resume=<id>` or `-r <id>`; Claude Code and Grok Build share this form. */
export function resumeFlagSession(
  args: readonly string[],
  flags: readonly string[] = ['--resume', '-r'],
): string | undefined {
  const opts = options(args)
  for (let i = 0; i < opts.length; i++) {
    const a = opts[i]!
    let id: string | undefined
    for (const f of flags) {
      if (a.startsWith(`${f}=`)) {
        id = a.slice(f.length + 1)
        break
      }
      if (a === f) {
        id = opts[i + 1]
        break
      }
    }
    if (isSessionId(id)) return id
  }
  return undefined
}

/** The arguments without the by-id resume `resumeFlagSession` reads; the rest keep their order (ADR-0009). */
export function withoutResumeFlag(
  args: readonly string[],
  flags: readonly string[] = ['--resume', '-r'],
): string[] {
  const end = args.indexOf('--')
  const opts = end === -1 ? args : args.slice(0, end)
  const kept: string[] = []
  for (let i = 0; i < opts.length; i++) {
    const a = opts[i]!
    let matchedInline = false
    let matchedNext = false
    for (const f of flags) {
      if (a.startsWith(`${f}=`) && isSessionId(a.slice(f.length + 1))) {
        matchedInline = true
        break
      }
      if (a === f && isSessionId(opts[i + 1])) {
        matchedNext = true
        break
      }
    }
    if (matchedInline) continue
    if (matchedNext) {
      i++
      continue
    }
    kept.push(a)
  }
  return end === -1 ? kept : [...kept, ...args.slice(end)]
}

/** The first UUID after the `resume` subcommand (`codex resume [options] <id>`). */
export function resumeSubcommandSession(args: readonly string[]): string | undefined {
  const opts = options(args)
  const at = opts.indexOf('resume')
  return at === -1 ? undefined : opts.slice(at + 1).find(isSessionId)
}

function statTypeMtime(p: string, type: 'file' | 'dir'): number | undefined {
  try {
    const st = statSync(p, { throwIfNoEntry: false })
    if (!st) return undefined
    return (type === 'file' ? st.isFile() : st.isDirectory()) ? st.mtimeMs : undefined
  } catch {
    return undefined
  }
}

/** Modification time in ms of `path` when it is a directory (Claude `session-env/<id>`, ADR-0009). */
export const dirWrittenAt = async (path: string): Promise<number | undefined> => statTypeMtime(path, 'dir')

/** `<dir>/*` + `/<entry>`: one level of grouping directories (Claude projects, Grok working directories). */
export async function groupedEntryWrittenAt(
  dir: string,
  entry: string,
  type: 'file' | 'dir',
): Promise<number | undefined> {
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return undefined
  }
  // WHY: direct sync stat avoids hundreds of sequential libuv threadpool round-trips across project directories.
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const at = statTypeMtime(join(dir, e.name, entry), type)
    if (at !== undefined) return at
  }
  return undefined
}

/** A file anywhere under `dir` whose name ends with `suffix` (Codex `sessions/YYYY/MM/DD/rollout-…-<id>.jsonl`). */
export async function nestedFileWrittenAt(dir: string, suffix: string): Promise<number | undefined> {
  // WHY: walking date folders newest-first with readdirSync avoids slow recursive readdir and hits recent sessions immediately.
  const walk = (atDir: string): number | undefined => {
    let entries: Dirent[]
    try {
      entries = readdirSync(atDir, { withFileTypes: true })
    } catch {
      return undefined
    }
    const subDirs: string[] = []
    for (const e of entries) {
      if (e.isDirectory()) subDirs.push(e.name)
      else if (e.name.endsWith(suffix)) {
        const mtime = statTypeMtime(join(atDir, e.name), 'file')
        if (mtime !== undefined) return mtime
      }
    }
    if (!subDirs.length) return undefined
    subDirs.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    for (const name of subDirs) {
      const found = walk(join(atDir, name))
      if (found !== undefined) return found
    }
    return undefined
  }
  return walk(dir)
}
