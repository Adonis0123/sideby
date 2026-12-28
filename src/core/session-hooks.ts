// The hooks sideby adds to a session it starts (Network Guard §3.35, Unattended Mode §3.37) and how they go together
// with each other and with Auto Handoff's (§3.17). Claude Code takes one `--settings`, so every part goes into one file
// sideby writes in its state folder; Codex takes `-c hooks.<event>=[…]`, where a second value for the same event would
// replace the first, so the entries of one event go into one value. Nothing is written into a Host directory.
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ownedFolder, writeFileAtomic } from './fs-safe.ts'

/** Claude Code `hooks` entries: per event, its matcher groups. */
export type ClaudeHooks = Record<string, unknown[]>

/** One feature's session hooks. */
export interface SessionHookPart {
  /** Its folder in the state directory, and its part of the settings file's name: `network`, `unattended`. */
  id: string
  claude: ClaudeHooks
  /** Per Codex event, the inline TOML tables of its list, such as `{matcher="…",hooks=[{type="command",command="…"}]}`. */
  codex: Record<string, string[]>
  /**
   * Other top-level Claude settings it adds to the same file, such as `autoMemoryDirectory` (Shared Project Memory,
   * ADR-0081). Claude only.
   */
  settings?: Record<string, unknown>
  /** ADR-0106: other Codex `-c` values it adds, one per key, such as `skills.config=[…]` (Skill Scopes). Codex only. */
  codexConfig?: string[]
  /** Added to the file's name when `settings` differ per Launch, so two Launches never share one file. */
  fileKey?: string
}

const REAL_MAIN = fileURLToPath(
  new URL(`../cli/main${extname(fileURLToPath(import.meta.url))}`, import.meta.url),
)

function sameEntry(argv1: string | undefined, real: string): string | undefined {
  if (!argv1) return undefined
  const abs = resolve(argv1)
  try {
    return realpathSync(abs) === realpathSync(real) ? abs : undefined
  } catch {
    return undefined
  }
}

function isSidebyEntry(path: string | undefined, real: string): path is string {
  if (!path) return false
  try {
    const target = realpathSync(path)
    if (!statSync(target).isFile()) return false
    for (let dir = dirname(target); ; ) {
      const pkgPath = join(dir, 'package.json')
      if (statSync(pkgPath, { throwIfNoEntry: false })?.isFile()) {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: unknown; bin?: unknown }
        if (pkg.name !== 'sideby') return false
        const bin =
          typeof pkg.bin === 'string'
            ? pkg.bin
            : pkg.bin && typeof pkg.bin === 'object'
              ? (pkg.bin as Record<string, unknown>).sideby
              : undefined
        if (typeof bin === 'string') {
          try {
            if (realpathSync(resolve(dir, bin)) === target) return true
          } catch {
            // WHY: a source checkout has no built dist/ entry yet; allow `real` itself below.
          }
        }
        return target === realpathSync(real)
      }
      const up = dirname(dir)
      if (up === dir) return false
      dir = up
    }
  } catch {
    return false
  }
}

/**
 * WHY: check `argv1` once at startup while the started-by link still resolves to this copy. A long-running
 * `sideby run` (Auto Handoff) builds hooks hours later, after `pnpm local --off` or an update has repointed
 * `bin/sideby` to another install; comparing `realpath` then would fail and fall back to this stale copy.
 * Each call still verifies the link resolves to a sideby package's bin entry, falling back to `real` otherwise.
 */
export function createHookCommand(
  argv1: string | undefined = process.argv[1],
  real: string = REAL_MAIN,
): (entry: string, family: string, event: string) => string {
  const startedBy = sameEntry(argv1, real)
  return (entry, family, event) => {
    const main = isSidebyEntry(startedBy, real) ? startedBy : real
    const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
    const safe = (s: string) => !/["\\\n]/.test(s)
    const bin = safe(process.execPath) && safe(main) ? `${q(process.execPath)} ${q(main)}` : 'sideby'
    return `${bin} ${entry} ${family} ${event}`
  }
}

const defaultHookCommand = createHookCommand()

/**
 * The command a Host runs for a hook entry: this Node and this sideby by absolute path, never `sideby` by name. A
 * missing or older `sideby` on PATH would fail the hook, and a failing hook lets the Host go on.
 *
 * The path is the one this process was started by (`argv1`, such as the global `bin/sideby` link) when it leads to
 * this sideby's entry at startup, and the entry's real path otherwise. Node resolves links in `import.meta.url`, so the
 * real path names one installed copy: a session started from a Local Build (`pnpm local`) would keep running that copy
 * after `pnpm local --off` or an update. The started-by path follows whatever sideby is installed there now.
 */
export function sidebyHookCommand(
  entry: string,
  family: string,
  event: string,
  ...rest: [argv1?: string]
): string {
  return rest.length > 0
    ? createHookCommand(rest[0])(entry, family, event)
    : defaultHookCommand(entry, family, event)
}

/** Every part's Claude hooks in one object, each event's groups in part order. */
export function mergeClaudeHooks(...parts: readonly ClaudeHooks[]): ClaudeHooks {
  const out: ClaudeHooks = {}
  for (const part of parts)
    for (const [e, list] of Object.entries(part)) out[e] = [...(out[e] ?? []), ...list]
  return out
}

/**
 * Host arguments that add every part's hooks to a session: one `--settings` file for Claude (in the first part's
 * folder, named after the parts: `network/claude-settings.json`, `network/claude-settings-unattended.json`), one
 * `-c hooks.<event>=[…]` per event for Codex. Empty for other Families or no parts.
 */
export async function sessionHookArgs(
  family: string,
  stateDir: string,
  parts: readonly SessionHookPart[],
): Promise<string[]> {
  if (!parts.length) return []
  if (family === 'claude') {
    // A real folder of the user that nobody else can write to, so the file is never written through a link.
    const dir = (await ownedFolder(stateDir, [parts[0]!.id], { create: true, private: true }))!
    const name = `claude-settings${parts
      .map((p, i) => `${i ? `-${p.id}` : ''}${p.fileKey ? `-${p.fileKey}` : ''}`)
      .join('')}.json`
    const hooks = mergeClaudeHooks(...parts.map((p) => p.claude))
    const settings = Object.assign({}, ...parts.map((p) => p.settings ?? {})) as Record<string, unknown>
    const body = { ...(Object.keys(hooks).length ? { hooks } : {}), ...settings }
    await writeFileAtomic(join(dir, name), `${JSON.stringify(body, null, 2)}\n`, 0o600)
    return ['--settings', join(dir, name)]
  }
  if (family === 'codex') {
    const events = new Map<string, string[]>()
    for (const p of parts)
      for (const [e, list] of Object.entries(p.codex)) events.set(e, [...(events.get(e) ?? []), ...list])
    return [
      ...[...events].flatMap(([e, list]) => ['-c', `hooks.${e}=[${list.join(',')}]`]),
      ...parts.flatMap((p) => (p.codexConfig ?? []).flatMap((v) => ['-c', v])),
    ]
  }
  return []
}

async function settingsOf(
  args: readonly string[],
): Promise<{ hooks?: ClaudeHooks } & Record<string, unknown>> {
  const at = args.indexOf('--settings')
  const file = at === -1 ? undefined : args[at + 1]
  if (!file) return {}
  try {
    const v = JSON.parse(file.trimStart().startsWith('{') ? file : await readFile(file, 'utf8')) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * Auto Handoff's Claude hook arguments with `extra` hooks added to its `--settings` file, written as `out` (Claude
 * Code takes one `--settings`). Auto Handoff's own hooks and options come first and are kept as they are.
 */
export async function withClaudeHooks(
  hookArgs: readonly string[],
  extra: ClaudeHooks,
  out: string,
  /** Other top-level settings to add, such as the session's `autoMemoryDirectory` (ADR-0081). */
  more: Record<string, unknown> = {},
): Promise<string[]> {
  const settings = await settingsOf(hookArgs)
  const hooks = mergeClaudeHooks(settings.hooks ?? {}, extra)
  await mkdir(dirname(out), { recursive: true, mode: 0o700 })
  await writeFileAtomic(out, `${JSON.stringify({ ...settings, ...more, hooks }, null, 2)}\n`, 0o600)
  const at = hookArgs.indexOf('--settings')
  return at === -1 ? [...hookArgs, '--settings', out] : hookArgs.map((a, i) => (i === at + 1 ? out : a))
}

/**
 * Claude `--settings` arguments with `dirs` added to the file's `permissions.additionalDirectories`, written as `out`.
 * Claude Code 2.1.326 asks the user to trust every `--add-dir` folder it has not seen before the session starts, and
 * exits on "No"; a folder from `--settings` becomes a working directory without that question (tried with Claude Code
 * 2.1.326 on 2026-11-17). Each folder is listed as given and, when a link leads to it, by its real path too.
 */
export async function withClaudeDirs(
  args: readonly string[],
  dirs: readonly string[],
  out: string,
): Promise<string[]> {
  const settings = await settingsOf(args)
  const permissions =
    settings.permissions && typeof settings.permissions === 'object' && !Array.isArray(settings.permissions)
      ? (settings.permissions as Record<string, unknown>)
      : {}
  const had = Array.isArray(permissions.additionalDirectories) ? permissions.additionalDirectories : []
  const add = dirs.flatMap((d) => {
    try {
      const real = realpathSync(d)
      return real === d ? [d] : [d, real]
    } catch {
      return [d]
    }
  })
  const additionalDirectories = [...new Set([...had, ...add])]
  await mkdir(dirname(out), { recursive: true, mode: 0o700 })
  await writeFileAtomic(
    out,
    `${JSON.stringify({ ...settings, permissions: { ...permissions, additionalDirectories } }, null, 2)}\n`,
    0o600,
  )
  const at = args.indexOf('--settings')
  return at === -1 ? [...args, '--settings', out] : args.map((a, i) => (i === at + 1 ? out : a))
}

/**
 * Auto Handoff's Claude hook arguments with the session's own sideby hooks (`sessionArgs`, from `sessionHookArgs`)
 * merged into one `--settings` file, written next to the session's file with `-handoff` added to its name. The
 * session file's other settings (`autoMemoryDirectory`, ADR-0081) come along.
 */
export async function withClaudeSessionHooks(
  hookArgs: readonly string[],
  sessionArgs: readonly string[],
): Promise<string[]> {
  const at = sessionArgs.indexOf('--settings')
  const file = at === -1 ? undefined : sessionArgs[at + 1]
  if (!file) return [...hookArgs]
  const { hooks: extra = {}, ...more } = await settingsOf(sessionArgs)
  return withClaudeHooks(
    hookArgs,
    extra,
    join(dirname(file), `${basename(file, '.json')}-handoff.json`),
    more,
  )
}
