import { realpath } from 'node:fs/promises'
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

export interface ParsedAgyDirFlags {
  firstFlag?: string
  geminiDir?: string
  appDataDir?: string
  missingValue: boolean
  strippedArgs: string[]
}

/** WHY: single parser for `--gemini[-_]dir` / `--app[-_]data[-_]dir` flags that also yields args stripped of those flags. */
export function parseAgyDirFlags(
  argv: readonly string[],
  skipValueFlags: ReadonlySet<string>,
): ParsedAgyDirFlags {
  let firstFlag: string | undefined
  let geminiDir: string | undefined
  let appDataDir: string | undefined
  let missingValue = false
  const strippedArgs: string[] = []

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--') {
      strippedArgs.push(...argv.slice(i))
      break
    }
    let matched = false
    for (const flag of AGY_GEMINI_DIR_FLAGS) {
      if (a === flag) {
        firstFlag ??= flag
        if (i + 1 < argv.length && argv[i + 1] !== '--') geminiDir = argv[++i]
        else missingValue = true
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
        else missingValue = true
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
    strippedArgs.push(a)
    if (skipValueFlags.has(a) && i + 1 < argv.length) {
      strippedArgs.push(argv[++i]!)
    }
  }
  return {
    ...(firstFlag ? { firstFlag } : {}),
    ...(geminiDir !== undefined ? { geminiDir } : {}),
    ...(appDataDir !== undefined ? { appDataDir } : {}),
    missingValue,
    strippedArgs,
  }
}

/** WHY: resolve explicit `--gemini_dir` / `--app_data_dir` flags into the target agy Account dir for sticky binding & disabled checks (ADR-0096 F01). */
export function findAgyDirTarget(
  argv: readonly string[],
  skipValueFlags: ReadonlySet<string>,
  home: string,
): { flag: string; dir: string | null } | undefined {
  const parsed = parseAgyDirFlags(argv, skipValueFlags)
  if (!parsed.firstFlag) return undefined
  if (parsed.missingValue) return { flag: parsed.firstFlag, dir: null }
  const baseGemini = parsed.geminiDir
    ? isAbsolute(parsed.geminiDir)
      ? resolve(parsed.geminiDir)
      : resolve(home, parsed.geminiDir)
    : join(home, '.gemini')
  const dir = parsed.appDataDir
    ? isAbsolute(parsed.appDataDir)
      ? resolve(parsed.appDataDir)
      : join(baseGemini, parsed.appDataDir)
    : join(baseGemini, 'antigravity-cli')
  return { flag: parsed.firstFlag, dir }
}

const PLAIN_AGY_ID = /^[A-Za-z0-9_-]{1,128}$/
const ISOLATED_SEG_RE = /(?:^|[/\\])agy-sessions[/\\]/

async function samePathOrReal(a: string, b: string): Promise<boolean> {
  const ra = resolve(a)
  const rb = resolve(b)
  if (ra === rb) return true
  const [pa, pb] = await Promise.all([realpath(ra).catch(() => ra), realpath(rb).catch(() => rb)])
  return pa === pb
}

async function isInsideAnyUserRoot(target: string, roots: readonly string[]): Promise<boolean> {
  const resolvedTarget = resolve(target)
  const realTarget = await realpath(resolvedTarget).catch(() => resolvedTarget)
  for (const r of roots) {
    const resolvedRoot = resolve(r)
    const rel = relative(resolvedRoot, resolvedTarget)
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return true
    const realRoot = await realpath(resolvedRoot).catch(() => resolvedRoot)
    const realRel = relative(realRoot, realTarget)
    if (realRel && !realRel.startsWith('..') && !isAbsolute(realRel)) return true
  }
  return false
}

export interface OrcaIsolatedSlotArgs {
  slotDir: string
  strippedArgs: string[]
}

/**
 * WHY: Orca 1.4.299+ launches per-chat isolated `agy acp` sessions with `--gemini-dir ~/.gemini` and
 * `--app-data-dir <rel>/orca/agy-sessions/<id>`. Recognize only that default-home isolated slot so `agy-shim`
 * can route extra Accounts cleanly while foreign/managed `--gemini-dir` or custom `--app-data-dir` overrides pass through.
 */
export async function detectOrcaIsolatedSlotArgs(
  argv: readonly string[],
  skipValueFlags: ReadonlySet<string>,
  home: string,
  env?: Env,
): Promise<OrcaIsolatedSlotArgs | null> {
  const parsed = parseAgyDirFlags(argv, skipValueFlags)
  if (!parsed.firstFlag || parsed.missingValue || !parsed.appDataDir) return null
  const defaultGemini = resolve(home, '.gemini')
  if (parsed.geminiDir !== undefined) {
    const givenGemini = isAbsolute(parsed.geminiDir)
      ? resolve(parsed.geminiDir)
      : resolve(home, parsed.geminiDir)
    if (!(await samePathOrReal(givenGemini, defaultGemini))) return null
  }
  const slotDir = isAbsolute(parsed.appDataDir)
    ? resolve(parsed.appDataDir)
    : resolve(defaultGemini, parsed.appDataDir)
  const slotName = basename(slotDir)
  const sessionsDir = dirname(slotDir)
  const orcaParent = dirname(sessionsDir)
  if (!PLAIN_AGY_ID.test(slotName) || basename(sessionsDir) !== 'agy-sessions') return null
  const userData = env?.ORCA_USER_DATA_PATH?.trim()
  if (userData && isAbsolute(userData) && (await samePathOrReal(orcaParent, userData))) {
    return { slotDir, strippedArgs: parsed.strippedArgs }
  }
  if (basename(orcaParent) !== 'orca') return null
  const roots = [
    home,
    env?.HOME,
    env?.USERPROFILE,
    env?.XDG_CONFIG_HOME,
    env?.XDG_DATA_HOME,
    env?.APPDATA,
    env?.LOCALAPPDATA,
  ].filter((v): v is string => typeof v === 'string' && v.length > 0 && isAbsolute(v))
  if (!(await isInsideAnyUserRoot(slotDir, roots))) return null
  return { slotDir, strippedArgs: parsed.strippedArgs }
}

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
