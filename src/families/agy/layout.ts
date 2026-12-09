import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { Account, Env } from '../../types.ts'

// WHY: leaf constants and path/flag helpers shared across agy family modules without circular imports (ADR-0090).
export const AGY_MAIN_DIR = '.gemini/antigravity-cli'
export const AGY_ACCOUNT_LAYOUT = '.gemini/antigravity-cli-<name>'
export const AGY_APP_DATA_PREFIX = 'antigravity-cli-'
export const AGY_FORCE_FILE_TOKEN_VAR = 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE'
export const AGY_OAUTH_TOKEN_FILE = 'antigravity-oauth-token'
export const AGY_GEMINI_DIR_FLAGS = ['--gemini_dir', '-gemini_dir', '--gemini-dir', '-gemini-dir'] as const
export const AGY_APP_DATA_DIR_FLAGS = [
  '--app_data_dir',
  '-app_data_dir',
  '--app-data-dir',
  '-app-data-dir',
] as const
export const AGY_DIR_FLAGS = [...AGY_GEMINI_DIR_FLAGS, ...AGY_APP_DATA_DIR_FLAGS] as const

export const agyAppDataRelDir = (name: string): string => `${AGY_APP_DATA_PREFIX}${name}`

export const agySelectArgs = (account: Pick<Account, 'isMain' | 'name'>): string[] =>
  account.isMain ? [] : [`--app_data_dir=${agyAppDataRelDir(account.name)}`]

export const agyOAuthTokenPath = (accountDir: string): string => join(accountDir, AGY_OAUTH_TOKEN_FILE)

/** WHY: detect user/config directory flags that would bypass sideby's registered agy account dir (ADR-0090). */
export function findAgyDirFlag(
  argv: readonly string[],
  skipValueFlags: ReadonlySet<string>,
): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--') break
    for (const flag of AGY_DIR_FLAGS) {
      if (a === flag || a.startsWith(`${flag}=`)) return flag
    }
    if (skipValueFlags.has(a)) i++
  }
  return undefined
}

/** WHY: resolve explicit `--gemini_dir` / `--app_data_dir` flags into the target agy Account dir for sticky binding & disabled checks (ADR-0096 F01). */
export function findAgyDirTarget(
  argv: readonly string[],
  skipValueFlags: ReadonlySet<string>,
  home: string,
): { flag: string; dir: string | null } | undefined {
  let firstFlag: string | undefined
  let geminiDir: string | undefined
  let appDataDir: string | undefined
  let missingVal = false

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--') break
    let matched = false
    for (const flag of AGY_GEMINI_DIR_FLAGS) {
      if (a === flag) {
        firstFlag ??= flag
        if (i + 1 < argv.length && argv[i + 1] !== '--') geminiDir = argv[++i]
        else missingVal = true
        matched = true
        break
      }
      if (a.startsWith(`${flag}=`)) {
        firstFlag ??= flag
        geminiDir = a.slice(flag.length + 1)
        matched = true
        break
      }
    }
    if (matched) continue
    for (const flag of AGY_APP_DATA_DIR_FLAGS) {
      if (a === flag) {
        firstFlag ??= flag
        if (i + 1 < argv.length && argv[i + 1] !== '--') appDataDir = argv[++i]
        else missingVal = true
        matched = true
        break
      }
      if (a.startsWith(`${flag}=`)) {
        firstFlag ??= flag
        appDataDir = a.slice(flag.length + 1)
        matched = true
        break
      }
    }
    if (matched) continue
    if (skipValueFlags.has(a)) i++
  }
  if (!firstFlag) return undefined
  if (missingVal) return { flag: firstFlag, dir: null }
  const baseGemini = geminiDir
    ? isAbsolute(geminiDir)
      ? resolve(geminiDir)
      : resolve(home, geminiDir)
    : join(home, '.gemini')
  const dir = appDataDir
    ? isAbsolute(appDataDir)
      ? resolve(appDataDir)
      : join(baseGemini, appDataDir)
    : join(baseGemini, 'antigravity-cli')
  return { flag: firstFlag, dir }
}

const PLAIN_AGY_ID = /^[A-Za-z0-9_-]{1,128}$/
const ISOLATED_SEG_RE = /(?:^|[/\\])agy-sessions[/\\]/

/** WHY: shared boundary check for Orca 1.4.299 isolated `.../orca/agy-sessions/<id>` transcript paths at read time (ADR-0088). */
export function orcaIsolatedTranscriptRoot(
  file: string,
  env?: Env,
): { isolated: false } | { isolated: true; safeRoot: string | null } {
  if (!ISOLATED_SEG_RE.test(file)) return { isolated: false }
  const resolved = resolve(file)
  if (basename(resolved) !== 'transcript.jsonl') return { isolated: true, safeRoot: null }
  const logs = dirname(resolved)
  const sysGen = dirname(logs)
  const conv = dirname(sysGen)
  const brain = dirname(conv)
  const isoDir = dirname(brain)
  const sessionsDir = dirname(isoDir)
  const orcaDir = dirname(sessionsDir)
  if (
    basename(logs) !== 'logs' ||
    basename(sysGen) !== '.system_generated' ||
    !PLAIN_AGY_ID.test(basename(conv)) ||
    basename(brain) !== 'brain' ||
    !PLAIN_AGY_ID.test(basename(isoDir)) ||
    basename(sessionsDir) !== 'agy-sessions' ||
    basename(orcaDir) !== 'orca'
  ) {
    return { isolated: true, safeRoot: null }
  }
  const roots = [
    env?.HOME,
    env?.USERPROFILE,
    env?.XDG_CONFIG_HOME,
    env?.XDG_DATA_HOME,
    env?.APPDATA,
    env?.LOCALAPPDATA,
  ].filter((v): v is string => typeof v === 'string' && v.length > 0 && isAbsolute(v))
  for (const r of roots) {
    const resolvedRoot = resolve(r)
    const rel = relative(resolvedRoot, isoDir)
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
      return { isolated: true, safeRoot: resolvedRoot }
    }
  }
  return { isolated: true, safeRoot: null }
}
