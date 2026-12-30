import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { writeFileAtomic } from '../../core/fs-safe.ts'
import { packageRoot } from '../../core/version.ts'
import type { Env } from '../../types.ts'

// WHY: an older Claude Code loads the mod folder as a plugin it cannot read.
export const MOD_MIN_VERSION = '2.1.287'

export function claudeModDir(): string | undefined {
  const root = packageRoot()
  const dir = root && join(root, 'mods', 'claude')
  return dir && existsSync(join(dir, '.claude-plugin', 'plugin.json')) ? dir : undefined
}

export function parseClaudeVersion(out: string): string | undefined {
  return /^\s*(\d+\.\d+\.\d+)/.exec(out)?.[1]
}

export function versionAtLeast(version: string, min: string): boolean {
  const a = version.split('.').map(Number)
  const b = min.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return true
}

export type VersionRunner = (bin: string, env: Env) => Promise<string>

const runVersion: VersionRunner = (bin, env) =>
  new Promise((resolve, reject) => {
    execFile(bin, ['--version'], { env: env as NodeJS.ProcessEnv, timeout: 5000 }, (err, out) =>
      err ? reject(err) : resolve(String(out)),
    )
  })

interface VersionCache {
  format: 1
  path: string
  mtimeMs: number
  size: number
  version: string
  /** ADR-0156: all the program printed; a build with a suffix has the same `version` as its release. */
  said: string
}

export async function claudeVersion(...given: Parameters<typeof claudeSays>): Promise<string | undefined> {
  return (await claudeSays(...given))?.version
}

export async function claudeSays(
  bin: string,
  env: Env,
  stateDir: string,
  run: VersionRunner = runVersion,
): Promise<{ version: string; said: string } | undefined> {
  let path: string
  let mtimeMs: number
  let size: number
  try {
    path = await realpath(bin)
    ;({ mtimeMs, size } = await stat(path))
  } catch {
    return undefined
  }
  const file = join(stateDir, 'cache', 'claude-version.json')
  try {
    const kept = JSON.parse(await readFile(file, 'utf8')) as Partial<VersionCache>
    if (
      kept.format === 1 &&
      kept.path === path &&
      kept.mtimeMs === mtimeMs &&
      kept.size === size &&
      typeof kept.version === 'string' &&
      typeof kept.said === 'string'
    )
      return { version: kept.version, said: kept.said }
  } catch {}
  let said: string
  try {
    said = (await run(path, env)).trim()
  } catch {
    return undefined
  }
  const version = parseClaudeVersion(said)
  if (!version) return undefined
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const entry: VersionCache = { format: 1, path, mtimeMs, size, version, said }
    await writeFileAtomic(file, `${JSON.stringify(entry)}\n`, 0o600)
  } catch {}
  return { version, said }
}

const HEADLESS = new Set(['-p', '--print'])

export async function withClaudeMod(
  args: readonly string[],
  opts: { bin: string | null; env: Env; stateDir: string; dir?: string; run?: VersionRunner },
): Promise<string[]> {
  const end = args.indexOf('--')
  const options = end === -1 ? args : args.slice(0, end)
  if (options.some((a) => HEADLESS.has(a))) return [...args]
  const dir = opts.dir ?? claudeModDir()
  if (!dir || !opts.bin) return [...args]
  const version = await claudeVersion(opts.bin, opts.env, opts.stateDir, opts.run)
  if (!version || !versionAtLeast(version, MOD_MIN_VERSION)) return [...args]
  // WHY: in front, since a subcommand (`mcp list`) refuses the flag after its name.
  return ['--plugin-dir', dir, ...args]
}

export const ORCA_AGENT_VIEW_VAR = 'ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR'

/**
 * WHY: Orca also appends the folder to `CLAUDE_CODE_PLUGIN_DIRS`, but an Account's settings can replace that value,
 * and Orca adds the flag itself only to a command whose program is `claude`, never to `sideby run`.
 */
export function withOrcaAgentView(args: readonly string[], env: Env): string[] {
  const dir = env[ORCA_AGENT_VIEW_VAR]
  if (!dir || !isAbsolute(dir) || args.some((a) => a === dir || a === `--plugin-dir=${dir}`)) return [...args]
  try {
    if (!statSync(dir).isDirectory()) return [...args]
  } catch {
    return [...args]
  }
  return ['--plugin-dir', dir, ...args]
}
