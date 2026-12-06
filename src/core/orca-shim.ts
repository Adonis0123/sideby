// WHY: ADR-0096 Orca Antigravity Chat PATH shim, login-shell block, conflict detection, and manual `[agy00x]` Chat tagging.
import { spawn } from 'node:child_process'
import { access, constants, mkdir, readFile, rm } from 'node:fs/promises'
import { basename, delimiter, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Env } from '../types.ts'
import { UserError } from './errors.ts'
import {
  lstatOrNull,
  ownedFolder,
  realpathOrNull,
  sha256,
  statOrNull,
  writeFileAtomic,
  writeIfUnchanged,
} from './fs-safe.ts'
import { which } from './launch.ts'
import { findOrcaBin } from './orca-chat.ts'
import type { Shell } from './shell-init.ts'
import { SHELLS } from './shell-init.ts'

export const SHIM_START = '# >>> sideby orca-shim >>>'
export const SHIM_END = '# <<< sideby orca-shim <<<'
export const SHIM_SCRIPT_MARKER = '# sideby orca-shim v1'
export const ORCA_ACCOUNT_INSPECT_TIMEOUT_MS = 3_000
export const ORCA_RENAME_TIMEOUT_MS = 5_000
const GENERIC_ORCA_TITLE = /^antigravity\s+chat$/i
const LEADING_AGY_TAG = /^\[agy(?::?[a-z0-9_-]+)*\]\s*/i

export interface OrcaAntigravityState {
  orcaInstalled: boolean
  accountsCount: number
  activeAccountId: string | null
  selectedAccountId: string | null
  orcaManagedConflict: boolean | null
  managedActive: boolean
  chatAgySignedOut: boolean | null
  chatUsesAgy: boolean | null
}

export type OrcaShimProbeStatus =
  | 'verified'
  | 'missing-from-path'
  | 'shadowed'
  | 'probe-failed'
  | 'not-checked'

export interface OrcaShimStatus {
  installed: boolean
  shimPath: string
  shimDir: string
  shimValid: boolean
  profileShell: Shell
  profileFile: string
  profileAdded: boolean
  profileLoaded: boolean
  profileModified: boolean
  realAgyPath: string | null
  shadowed: boolean
  shadowedBy: string | null
  probeStatus: OrcaShimProbeStatus
  active: boolean
  sidebyBin: string
}

export type OrcaProfileSetupResult =
  | { status: 'added' | 'removed'; shell: Shell; profileFile: string; target: string }
  | { status: 'unchanged'; shell: Shell; profileFile: string; reason: 'already-loaded' | 'not-added' }

export type OrcaCommandRunner = (
  bin: string,
  args: readonly string[],
  timeoutMs: number,
) => Promise<{ exitCode: number; stdout: string; stderr?: string }>

export type LoginPathProbe = (shell: Shell, home: string, env: Env) => Promise<string | null>

export function orcaShimDir(home: string, env: Env): string {
  const xdgData = env.XDG_DATA_HOME?.trim()
  const base = xdgData?.startsWith('/') ? xdgData : join(home, '.local', 'share')
  return join(base, 'sideby', 'shims')
}

export function orcaShimPath(home: string, env: Env): string {
  return join(orcaShimDir(home, env), 'agy')
}

export function orcaShimShell(env: Env): Shell {
  const name = basename(env.SHELL ?? '')
  return (SHELLS as readonly string[]).includes(name) ? (name as Shell) : 'zsh'
}

/**
 * WHY: Orca loads login-shell PATH via `zsh -ilc` on macOS, where `~/.zshrc` often prepends `~/.local/bin` after
 * `.zprofile`; writing to `$ZDOTDIR/.zlogin` runs last in both `-lc` and `-ilc` without racing `.zshrc` (ADR-0096).
 */
export async function orcaProfileFile(shell: Shell, home: string, env: Env): Promise<string> {
  if (shell === 'zsh') {
    const zdotdir = env.ZDOTDIR?.trim()
    return join(zdotdir?.startsWith('/') ? zdotdir : home, '.zlogin')
  }
  for (const name of ['.bash_profile', '.bash_login', '.profile']) {
    const candidate = join(home, name)
    if (await lstatOrNull(candidate)) return candidate
  }
  return join(home, '.profile')
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/** WHY: POSIX-compatible tagged PATH block prepending the shim dir only once and easily removed byte-for-byte (ADR-0096). */
export function orcaProfileBlock(home: string, env: Env): string {
  const dir = orcaShimDir(home, env)
  const quoted = shQuote(dir)
  return [
    SHIM_START,
    '# Route new Orca Antigravity Chats through sideby. Remove with: sideby orca teardown --yes',
    `case "\${PATH-}:" in ${quoted}:*) ;; *) export PATH=${quoted}"\${PATH:+:$PATH}" ;; esac`,
    SHIM_END,
    '',
  ].join('\n')
}

function findShimBlockRange(text: string): { start: number; end: number; block: string } | null {
  const start = text.indexOf(SHIM_START)
  if (start === -1) return null
  const endMarker = text.indexOf(SHIM_END, start + SHIM_START.length)
  if (endMarker === -1) return null
  let end = endMarker + SHIM_END.length
  if (text[end] === '\n') end++
  return { start, end, block: text.slice(start, end) }
}

/** WHY: distinguishes untouched sideby-generated blocks (including older exact templates) from user edits (ADR-0096 F04). */
function legacyOrcaProfileBlocks(home: string, env: Env): readonly string[] {
  const dir = orcaShimDir(home, env)
  const quoted = shQuote(dir)
  return [
    `${SHIM_START}\ncase ":\${PATH-}:" in *":${dir}:"*) ;; esac\n${SHIM_END}\n`,
    [
      SHIM_START,
      '# Route new Orca Antigravity Chats through sideby. Remove with: sideby orca teardown --yes',
      `case ":\${PATH-}:" in *":${dir}:"*) ;; *) export PATH=${quoted}"\${PATH:+:$PATH}" ;; esac`,
      SHIM_END,
      '',
    ].join('\n'),
  ]
}

function isGeneratedShimBlock(block: string, home: string, env: Env, allowLegacyUpgrade: boolean): boolean {
  if (block === orcaProfileBlock(home, env)) return true
  if (!allowLegacyUpgrade) return false
  return legacyOrcaProfileBlocks(home, env).includes(block)
}

/**
 * WHY: builds the standalone POSIX `/bin/sh` shim at `~/.local/share/sideby/shims/agy` that fast-paths all non-Chat
 * calls and unattributed readiness probes directly to real `agy`, while routing structured Orca ACP Chats through
 * `sideby agy-shim` with fail-closed error handling (ADR-0096).
 */
export function orcaShimScript(home: string, env: Env, sidebyArgs: readonly string[]): string {
  const shimDir = orcaShimDir(home, env)
  const fallbackLocalBin = join(home, '.local', 'bin')
  const quotedExec = sidebyArgs.map((a) => shQuote(a)).join(' ')
  return [
    '#!/bin/sh',
    SHIM_SCRIPT_MARKER,
    `SIDEBY_SHIM_DIR=${shQuote(shimDir)}`,
    'find_real_agy() {',
    '  set -f',
    '  old_ifs=$IFS',
    '  IFS=:',
    `  search_path="\${PATH:+$PATH:}"${shQuote(fallbackLocalBin)}`,
    '  for d in $search_path; do',
    '    [ -n "$d" ] || continue',
    '    cand="$d/agy"',
    '    [ -x "$cand" ] && [ ! -d "$cand" ] || continue',
    '    dir_real=$(CDPATH= cd -- "$d" 2>/dev/null && pwd -P || printf "%s" "$d")',
    '    shim_real=$(CDPATH= cd -- "$SIDEBY_SHIM_DIR" 2>/dev/null && pwd -P || printf "%s" "$SIDEBY_SHIM_DIR")',
    '    [ "$dir_real" = "$shim_real" ] && continue',
    '    IFS=$old_ifs',
    '    set +f',
    '    printf "%s\\n" "$cand"',
    '    return 0',
    '  done',
    '  IFS=$old_ifs',
    '  set +f',
    '  return 1',
    '}',
    'has_dir_flag() {',
    '  skip=0',
    '  for a in "$@"; do',
    '    if [ "$skip" -eq 1 ]; then skip=0; continue; fi',
    '    case "$a" in',
    '      --app_data_dir|--app_data_dir=*|-app_data_dir|-app_data_dir=*|--app-data-dir|--app-data-dir=*|-app-data-dir|-app-data-dir=*|--gemini_dir|--gemini_dir=*|-gemini_dir|-gemini_dir=*|--gemini-dir|--gemini-dir=*|-gemini-dir|-gemini-dir=*) return 0 ;;',
    '      --add-dir|--agent|--conversation|--effort|-i|--prompt-interactive|--input-format|--json-schema|--log-file|--mode|--model|--output-format|--print-timeout|--project|-r|--resume|--settings|-p|--print|--prompt) skip=1 ;;',
    '      --) return 1 ;;',
    '    esac',
    '  done',
    '  return 1',
    '}',
    // WHY: an extra Account's session exports AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 to everything it starts; without a dir flag
    // agy runs the Main Account, whose login is in the keychain, so the inherited variable would make it ask to sign in.
    'run_real_agy() {',
    '  real_agy=$(find_real_agy) || { echo "sideby: real agy binary not found on PATH" >&2; exit 127; }',
    '  has_dir_flag "$@" || unset AGY_CLI_FORCE_FILE_TOKEN_STORAGE',
    '  SIDEBY_AGY_SHIM_ACTIVE=1 exec "$real_agy" "$@"',
    '}',
    `if [ "\${SIDEBY_AGY_SHIM_ACTIVE:-}" = "1" ] || [ "\${ORCA_STRUCTURED_SESSION:-}" != "1" ]; then`,
    '  run_real_agy "$@"',
    'fi',
    'first_cmd=""',
    'skip_next=0',
    'for arg in "$@"; do',
    '  if [ "$skip_next" -eq 1 ]; then',
    '    skip_next=0',
    '    continue',
    '  fi',
    '  case "$arg" in',
    '    --app_data_dir|--app_data_dir=*|-app_data_dir|-app_data_dir=*|--app-data-dir|--app-data-dir=*|-app-data-dir|-app-data-dir=*|--gemini_dir|--gemini_dir=*|-gemini_dir|-gemini_dir=*|--gemini-dir|--gemini-dir=*|-gemini-dir|-gemini-dir=*)',
    '      run_real_agy "$@" ;;',
    '    --add-dir|--agent|--conversation|--effort|-i|--prompt-interactive|--input-format|--json-schema|--log-file|--mode|--model|--output-format|--print-timeout|--project|-r|--resume|--settings|-p|--print|--prompt)',
    '      skip_next=1 ;;',
    '    --)',
    '      break ;;',
    '    -*) ;;',
    '    *) if [ -z "$first_cmd" ]; then first_cmd="$arg"; fi ;;',
    '  esac',
    'done',
    'if [ "$first_cmd" != "acp" ]; then',
    '  run_real_agy "$@"',
    'fi',
    `exec ${quotedExec} agy-shim -- "$@"`,
    'echo "sideby: failed to start sideby agy-shim; run sideby orca teardown --yes if uninstalled" >&2',
    'exit 1',
    '',
  ].join('\n')
}

export async function findRealAgyBin(env: Env, home: string): Promise<string | null> {
  const shimDir = orcaShimDir(home, env)
  const shimReal = (await realpathOrNull(shimDir)) ?? shimDir
  const seen = new Set<string>()
  const dirs = [...(env.PATH ?? '').split(delimiter), join(home, '.local', 'bin')].filter(Boolean)
  for (const dir of dirs) {
    const dirReal = (await realpathOrNull(dir)) ?? dir
    if (dirReal === shimReal || seen.has(dirReal)) continue
    seen.add(dirReal)
    const cand = join(dir, 'agy')
    try {
      await access(cand, constants.X_OK)
      const st = await statOrNull(cand)
      if (!st?.isFile()) continue
      const content = await readFile(cand, 'utf8').catch(() => '')
      if (content.includes(SHIM_SCRIPT_MARKER)) continue
      return cand
    } catch {
      // continue searching
    }
  }
  return null
}

function defaultRunCommand(
  bin: string,
  args: readonly string[],
  timeoutMs: number,
  env: Env,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, [...args], { env: env as NodeJS.ProcessEnv, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch {
      resolve({ exitCode: 1, stdout: '', stderr: 'spawn failed' })
      return
    }
    const finish = (code: number) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ exitCode: code, stdout, stderr })
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM')
      } catch {
        // ignore
      }
      finish(1)
    }, timeoutMs)
    timer.unref?.()
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (c: string) => {
      if (stdout.length < 1024 * 1024) stdout += c
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (c: string) => {
      if (stderr.length < 256 * 1024) stderr += c
    })
    child.once('error', () => finish(1))
    child.once('close', (code) => finish(code ?? 1))
  })
}

export function parseOrcaAntigravityInspect(
  ans: { exitCode: number; stdout: string } | null,
  orcaInstalled: boolean,
): OrcaAntigravityState {
  if (!orcaInstalled || !ans || ans.exitCode !== 0) {
    return {
      orcaInstalled,
      accountsCount: 0,
      activeAccountId: null,
      selectedAccountId: null,
      orcaManagedConflict: orcaInstalled ? null : false,
      managedActive: false,
      chatAgySignedOut: null,
      chatUsesAgy: null,
    }
  }
  try {
    const parsed = JSON.parse(ans.stdout) as { ok?: unknown; result?: Record<string, unknown> }
    if (parsed?.ok !== true || !parsed.result || typeof parsed.result !== 'object') {
      throw new Error('invalid')
    }
    const r = parsed.result
    const accounts = Array.isArray(r.accounts) ? r.accounts : []
    const activeAccountId =
      typeof r.activeAccountId === 'string' && r.activeAccountId ? r.activeAccountId : null
    const selectedAccountId =
      typeof r.selectedAccountId === 'string' && r.selectedAccountId ? r.selectedAccountId : null
    const managedActive = Boolean(activeAccountId || selectedAccountId)
    const orcaManagedConflict = accounts.length > 0 || managedActive
    const chatAgySignedOut = typeof r.chatAgySignedOut === 'boolean' ? r.chatAgySignedOut : null
    const chatUsesAgy = typeof r.chatUsesAgy === 'boolean' ? r.chatUsesAgy : null
    return {
      orcaInstalled: true,
      accountsCount: accounts.length,
      activeAccountId,
      selectedAccountId,
      orcaManagedConflict,
      managedActive,
      chatAgySignedOut,
      chatUsesAgy,
    }
  } catch {
    return {
      orcaInstalled: true,
      accountsCount: 0,
      activeAccountId: null,
      selectedAccountId: null,
      orcaManagedConflict: null,
      managedActive: false,
      chatAgySignedOut: null,
      chatUsesAgy: null,
    }
  }
}

export async function inspectOrcaAntigravity(
  env: Env,
  deps: { findBin?: (env: Env) => Promise<string | null>; run?: OrcaCommandRunner } = {},
): Promise<OrcaAntigravityState> {
  const bin = await (deps.findBin ?? findOrcaBin)(env)
  if (!bin) return parseOrcaAntigravityInspect(null, false)
  const run = deps.run ?? ((b, a, ms) => defaultRunCommand(b, a, ms, env))
  const ans = await run(
    bin,
    ['account', 'list', '--agent', 'antigravity', '--json'],
    ORCA_ACCOUNT_INSPECT_TIMEOUT_MS,
  ).catch(() => null)
  return parseOrcaAntigravityInspect(ans, true)
}

async function defaultProbeLoginPath(shell: Shell, home: string, env: Env): Promise<string | null> {
  const shellBin = shell === 'bash' ? 'bash' : 'zsh'
  const args =
    shell === 'bash' ? ['-lc', 'printf "%s" "$PATH"'] : ['-ilc', 'printf "__SIDEBY_PATH__%s__END__" "$PATH"']
  const res = await defaultRunCommand(shellBin, args, 3_000, { ...env, HOME: home })
  if (res.exitCode !== 0) return null
  if (shell === 'bash') return res.stdout.trim() || null
  const m = /__SIDEBY_PATH__(.*?)__END__/s.exec(res.stdout)
  return m?.[1]?.trim() || null
}

async function resolveSidebyArgs(env: Env): Promise<string[]> {
  // WHY: mirror sidebyHookCommand() so the shim invokes the stable global `sideby` bin or this Node+entry (ADR-0096).
  const onPath = await which('sideby', env)
  const selfEntry = fileURLToPath(
    new URL(`../cli/main${extname(fileURLToPath(import.meta.url))}`, import.meta.url),
  )
  if (onPath && !onPath.includes('/_npx/')) {
    const [realBin, realSelf] = await Promise.all([realpathOrNull(onPath), realpathOrNull(selfEntry)])
    if (realBin && realSelf && realBin === realSelf) return [onPath]
  }
  const arg1 = process.argv[1]
  if (arg1 && !arg1.includes('/_npx/')) {
    const [realArg, realSelf] = await Promise.all([realpathOrNull(arg1), realpathOrNull(selfEntry)])
    if (realArg && realSelf && realArg === realSelf) {
      return basename(arg1) === 'sideby' ? [arg1] : [process.execPath, arg1]
    }
  }
  if (!selfEntry.includes('/_npx/')) return [process.execPath, selfEntry]
  return ['sideby']
}

export async function checkOrcaShimStatus(opts: {
  home: string
  env: Env
  probeLoginPath?: LoginPathProbe
}): Promise<OrcaShimStatus> {
  const { home, env } = opts
  const shimDir = orcaShimDir(home, env)
  const shimPath = orcaShimPath(home, env)
  const shell = orcaShimShell(env)
  const profileFile = await orcaProfileFile(shell, home, env)
  const block = orcaProfileBlock(home, env)
  const profileText = await readFile(profileFile, 'utf8').catch(() => '')
  const blockRange = findShimBlockRange(profileText)
  const profileAdded = blockRange !== null
  const profileModified = Boolean(blockRange && !isGeneratedShimBlock(blockRange.block, home, env, false))
  const profileLoaded = blockRange ? blockRange.block === block : profileText.includes(shimDir)
  const shimSt = await lstatOrNull(shimPath)
  const shimContent = shimSt?.isFile() ? await readFile(shimPath, 'utf8').catch(() => '') : ''
  const installed = Boolean(shimSt?.isFile() && shimContent.includes(SHIM_SCRIPT_MARKER))
  const shimValid = installed && Boolean((shimSt!.mode & 0o111) !== 0)
  const realAgyPath = await findRealAgyBin(env, home)
  const inv = await resolveSidebyArgs(env)

  let shadowed = false
  let shadowedBy: string | null = null
  let probeStatus: OrcaShimProbeStatus = 'not-checked'
  if (installed && profileLoaded) {
    const loginPath = await (opts.probeLoginPath ?? defaultProbeLoginPath)(shell, home, env)
    if (loginPath === null) {
      probeStatus = 'probe-failed'
    } else {
      const shimReal = (await realpathOrNull(shimDir)) ?? shimDir
      let seenShim = false
      for (const dir of loginPath.split(delimiter).filter(Boolean)) {
        const dirReal = (await realpathOrNull(dir)) ?? dir
        if (dirReal === shimReal) {
          seenShim = true
          break
        }
        const cand = join(dir, 'agy')
        try {
          await access(cand, constants.X_OK)
          shadowed = true
          shadowedBy = cand
          break
        } catch {
          // continue
        }
      }
      probeStatus = shadowed ? 'shadowed' : seenShim ? 'verified' : 'missing-from-path'
    }
  }
  const active = installed && shimValid && profileLoaded && probeStatus === 'verified'
  return {
    installed,
    shimPath,
    shimDir,
    shimValid,
    profileShell: shell,
    profileFile,
    profileAdded,
    profileLoaded,
    profileModified,
    realAgyPath,
    shadowed,
    shadowedBy,
    probeStatus,
    active,
    sidebyBin: inv.join(' '),
  }
}

export interface OrcaSetupPlan {
  shimPath: string
  profileFile: string
  profileShell: Shell
  block: string
  realAgyPath: string | null
  profileModified: boolean
  probeStatus: OrcaShimProbeStatus
  shadowedBy: string | null
  changed: boolean
  alreadyActive: boolean
}

export async function planOrcaSetup(opts: {
  home: string
  env: Env
  probeLoginPath?: LoginPathProbe
}): Promise<OrcaSetupPlan> {
  const st = await checkOrcaShimStatus(opts)
  const block = orcaProfileBlock(opts.home, opts.env)
  const inv = await resolveSidebyArgs(opts.env)
  const expectedShim = orcaShimScript(opts.home, opts.env, inv)
  const currentShim = await readFile(st.shimPath, 'utf8').catch(() => null)
  const needsShim = currentShim !== expectedShim || !st.shimValid
  const needsProfile = !st.profileLoaded
  if (st.profileAdded) {
    const profileText = await readFile(st.profileFile, 'utf8').catch(() => '')
    const range = findShimBlockRange(profileText)
    if (range && !isGeneratedShimBlock(range.block, opts.home, opts.env, true)) {
      throw new UserError(
        `${st.profileFile} has a modified sideby orca-shim block; inspect or remove it manually to keep your edits`,
        { code: 'profile-modified' },
      )
    }
  }
  return {
    shimPath: st.shimPath,
    profileFile: st.profileFile,
    profileShell: st.profileShell,
    block,
    realAgyPath: st.realAgyPath,
    profileModified: st.profileModified,
    probeStatus: st.probeStatus,
    shadowedBy: st.shadowedBy,
    changed: needsShim || needsProfile,
    alreadyActive: st.active && !needsShim && !needsProfile,
  }
}

export async function applyOrcaSetup(opts: { home: string; env: Env; entryPath?: string }): Promise<{
  shimWritten: boolean
  profileResult: OrcaProfileSetupResult
  shimPath: string
  profileFile: string
  shell: Shell
}> {
  const { home, env } = opts
  const selfUrl = fileURLToPath(import.meta.url)
  const entry = opts.entryPath ?? process.argv[1] ?? ''
  if (entry.includes('/_npx/') || selfUrl.includes('/_npx/')) {
    throw new UserError('sideby is running from the npx cache; install with `npm i -g sideby` first')
  }
  const inv = await resolveSidebyArgs(env)
  if (inv[0] === 'sideby') {
    const onPath = await which('sideby', env)
    if (!onPath || onPath.includes('/_npx/') || !(await realpathOrNull(onPath))) {
      throw new UserError(
        'sideby is missing from PATH or comes from npx cache; install with `npm i -g sideby` first',
      )
    }
  }
  const shimPath = orcaShimPath(home, env)
  const shimDir = orcaShimDir(home, env)
  const shimSt = await lstatOrNull(shimPath)
  if (shimSt?.isSymbolicLink()) {
    throw new UserError(`${shimPath} is a symlink; remove it first and run \`sideby orca setup --yes\` again`)
  }
  const shell = orcaShimShell(env)
  const profileFile = await orcaProfileFile(shell, home, env)
  const block = orcaProfileBlock(home, env)
  const target = (await lstatOrNull(profileFile))?.isSymbolicLink()
    ? ((await realpathOrNull(profileFile)) ?? profileFile)
    : profileFile
  const info = await statOrNull(target)
  if (info && !info.isFile()) {
    throw new UserError(`${profileFile} is not a regular file; add this line manually:\n${block}`)
  }
  const currentText = info ? await readFile(target, 'utf8') : ''
  const range = findShimBlockRange(currentText)
  if (range && !isGeneratedShimBlock(range.block, home, env, true)) {
    throw new UserError(
      `${profileFile} has a modified sideby orca-shim block; inspect or remove it manually to keep your edits`,
      { code: 'profile-modified' },
    )
  }

  const dataRoot = dirname(dirname(shimDir))
  await mkdir(dataRoot, { recursive: true })
  const sidebyDir = await ownedFolder(dataRoot, ['sideby', 'shims'], { create: true, private: false })
  if (!sidebyDir) throw new UserError(`cannot create shim directory ${shimDir}`)
  const script = orcaShimScript(home, env, inv)
  const existingShim = await readFile(shimPath, 'utf8').catch(() => null)
  let shimWritten = false
  if (existingShim !== script || !shimSt || (shimSt.mode & 0o111) === 0) {
    await writeFileAtomic(shimPath, script, 0o755)
    shimWritten = true
  }

  if (range ? range.block === block : currentText.includes(shimDir)) {
    return {
      shimWritten,
      profileResult: { status: 'unchanged', shell, profileFile, reason: 'already-loaded' },
      shimPath,
      profileFile,
      shell,
    }
  }
  const before = info ? currentText : null
  const after = range
    ? `${currentText.slice(0, range.start)}${block}${currentText.slice(range.end)}`
    : `${before ?? ''}${before && !before.endsWith('\n') ? '\n' : ''}${before ? '\n' : ''}${block}`
  const ok = await writeIfUnchanged(
    target,
    before === null ? null : sha256(before),
    after,
    info ? info.mode & 0o777 : 0o644,
  )
  if (!ok) throw new UserError(`${profileFile} changed while sideby was writing it; try again`)
  return {
    shimWritten,
    profileResult: { status: 'added', shell, profileFile, target },
    shimPath,
    profileFile,
    shell,
  }
}

export async function planOrcaTeardown(opts: {
  home: string
  env: Env
  nonMainBoundCount: number
  probeLoginPath?: LoginPathProbe
}): Promise<{
  shimPath: string
  profileFile: string
  profileShell: Shell
  shimExists: boolean
  profileAdded: boolean
  profileModified: boolean
  nonMainBoundCount: number
  changed: boolean
}> {
  const st = await checkOrcaShimStatus(opts)
  const shimPresent = Boolean(await lstatOrNull(st.shimPath))
  if (st.profileModified) {
    throw new UserError(
      `${st.profileFile} has a modified sideby orca-shim block; edit it manually so your changes stay safe`,
      { code: 'profile-modified' },
    )
  }
  return {
    shimPath: st.shimPath,
    profileFile: st.profileFile,
    profileShell: st.profileShell,
    shimExists: shimPresent,
    profileAdded: st.profileAdded,
    profileModified: st.profileModified,
    nonMainBoundCount: opts.nonMainBoundCount,
    changed: st.installed || st.profileAdded,
  }
}

export async function applyOrcaTeardown(opts: { home: string; env: Env }): Promise<{
  shimRemoved: boolean
  profileResult: OrcaProfileSetupResult
  shimPath: string
  profileFile: string
}> {
  const { home, env } = opts
  const shimPath = orcaShimPath(home, env)
  const shell = orcaShimShell(env)
  const profileFile = await orcaProfileFile(shell, home, env)
  const expectedBlock = orcaProfileBlock(home, env)

  let profileResult: OrcaProfileSetupResult = {
    status: 'unchanged',
    shell,
    profileFile,
    reason: 'not-added',
  }
  const target = (await lstatOrNull(profileFile))?.isSymbolicLink()
    ? ((await realpathOrNull(profileFile)) ?? profileFile)
    : profileFile
  const info = await statOrNull(target)
  if (info?.isFile()) {
    const before = await readFile(target, 'utf8')
    const range = findShimBlockRange(before)
    if (range) {
      if (!isGeneratedShimBlock(range.block, home, env, false)) {
        throw new UserError(
          `${profileFile} has a modified sideby orca-shim block; edit it manually so your changes stay safe`,
          { code: 'profile-modified' },
        )
      }
      if (range.block === expectedBlock) {
        const prefix = before.slice(0, range.start)
        const suffix = before.slice(range.end)
        const cleanPrefix =
          prefix.endsWith('\n\n') || (prefix.endsWith('\n') && suffix.startsWith('\n'))
            ? prefix.slice(0, -1)
            : prefix
        const after = `${cleanPrefix}${suffix}`
        const ok = await writeIfUnchanged(target, sha256(before), after, info.mode & 0o777)
        if (!ok) throw new UserError(`${profileFile} changed while sideby was writing it; try again`)
        profileResult = { status: 'removed', shell, profileFile, target }
      }
    }
  }

  let shimRemoved = false
  const shimSt = await lstatOrNull(shimPath)
  if (shimSt?.isFile()) {
    const content = await readFile(shimPath, 'utf8').catch(() => '')
    if (content.includes(SHIM_SCRIPT_MARKER)) {
      await rm(shimPath, { force: true })
      shimRemoved = true
    }
  }
  return { shimRemoved, profileResult, shimPath, profileFile }
}

/**
 * WHY: idempotently adds or updates a leading `[agy00x]` tag on an Orca Chat title while refusing untitled
 * `"Antigravity Chat"` placeholders so real titles stay clean and zero prompt tokens are spent (ADR-0096).
 */
export function formatTaggedChatTitle(
  currentTitle: string,
  accountLabel: string,
):
  | {
      ok: true
      title: string
      changed: boolean
    }
  | { ok: false; reason: string } {
  const cleanTitle = currentTitle.replace(/\s+/g, ' ').trim()
  const cleanLabel = accountLabel.trim()
  if (!cleanTitle || GENERIC_ORCA_TITLE.test(cleanTitle)) {
    return {
      ok: false,
      reason:
        'Chat still uses the generic "Antigravity Chat" title; give it a real title first, then run `sideby orca tag` again.',
    }
  }
  if (!cleanLabel) return { ok: false, reason: 'Account label is empty' }
  const desiredPrefix = `[${cleanLabel}] `
  const base = cleanTitle.replace(LEADING_AGY_TAG, '').trim()
  if (!base) {
    return { ok: false, reason: 'Chat title has no descriptive text besides a tag' }
  }
  const nextTitle = `${desiredPrefix}${base}`
  return { ok: true, title: nextTitle, changed: nextTitle !== cleanTitle }
}

export async function tagOrcaChat(
  env: Env,
  orcaSessionId: string,
  newTitle: string,
  deps: { findBin?: (env: Env) => Promise<string | null>; run?: OrcaCommandRunner } = {},
): Promise<{ ok: true; title: string } | { ok: false; error: string }> {
  const bin = await (deps.findBin ?? findOrcaBin)(env)
  if (!bin) return { ok: false, error: 'Orca CLI is not installed' }
  const run = deps.run ?? ((b, a, ms) => defaultRunCommand(b, a, ms, env))
  const res = await run(
    bin,
    ['chat', 'rename', '--session', orcaSessionId, '--name', newTitle, '--json'],
    ORCA_RENAME_TIMEOUT_MS,
  )
  if (res.exitCode !== 0) {
    try {
      const parsed = JSON.parse(res.stdout) as { error?: { message?: string } }
      if (parsed?.error?.message) return { ok: false, error: parsed.error.message }
    } catch {
      // fall through
    }
    return { ok: false, error: (res.stderr ?? '').trim() || 'Orca chat rename failed' }
  }
  return { ok: true, title: newTitle }
}
