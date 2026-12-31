import { readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ownedFolder, writeFileAtomic } from './fs-safe.ts'

export type ClaudeHooks = Record<string, unknown[]>

export interface SessionHookPart {
  id: string
  claude: ClaudeHooks
  codex: Record<string, string[]>
  settings?: Record<string, unknown>
  codexConfig?: string[]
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

// WHY: an absolute path, not `sideby` from PATH: a failing hook lets the Host go on. `argv1` is compared
// once, at startup: a long `sideby run` builds hooks hours later, when an update may have moved the link.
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

export function mergeClaudeHooks(...parts: readonly ClaudeHooks[]): ClaudeHooks {
  const out: ClaudeHooks = {}
  for (const part of parts)
    for (const [e, list] of Object.entries(part)) out[e] = [...(out[e] ?? []), ...list]
  return out
}

// WHY: Claude Code takes one `--settings`, and a second Codex `-c hooks.<event>` replaces the first.
export async function sessionHookArgs(
  family: string,
  stateDir: string,
  parts: readonly SessionHookPart[],
): Promise<string[]> {
  if (!parts.length) return []
  if (family === 'claude') {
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

export async function withClaudeHooks(
  hookArgs: readonly string[],
  extra: ClaudeHooks,
  out: string,
  more: Record<string, unknown> = {},
): Promise<string[]> {
  const settings = await settingsOf(hookArgs)
  const hooks = mergeClaudeHooks(settings.hooks ?? {}, extra)
  await mkdir(dirname(out), { recursive: true, mode: 0o700 })
  await writeFileAtomic(out, `${JSON.stringify({ ...settings, ...more, hooks }, null, 2)}\n`, 0o600)
  const at = hookArgs.indexOf('--settings')
  return at === -1 ? [...hookArgs, '--settings', out] : hookArgs.map((a, i) => (i === at + 1 ? out : a))
}

// WHY: Claude Code 2.1.326 asks to trust each new `--add-dir` folder and exits on No; settings do not ask.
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
