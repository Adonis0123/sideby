// Keeps an installed Orca `local.sideby-sessions` plugin in sync with sideby updates (ADR-0119).
// Detects installation by reading Orca's local plugin metadata (zero subprocesses when not installed), checks
// whether the installed source matches this sideby package, refreshes via `orca plugin update local.sideby-sessions
// --json`, and never passes `--approve` automatically.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { access, constants, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ORCA_APP_CLI } from '../panel/orca.ts'
import type { Env } from '../types.ts'
import { which } from './launch.ts'
import { compareVersions } from './version.ts'
import { askWindowsDirs, type WindowsExec } from './windows-dirs.ts'

export const ORCA_PLUGIN_KEY = 'local.sideby-sessions'
export const ORCA_PLUGIN_UPDATE_COMMAND = `orca plugin update ${ORCA_PLUGIN_KEY}`
const HASH_RE = /^[a-f0-9]{16,128}$/i
const APPROVE_FP_RE = /^ap1-[a-f0-9]{16,128}$/i
const WSL_UNC_RE = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)\\(.*)$/i
const WIN_SYSTEM_USERS = new Set(['all users', 'default', 'default user', 'public'])
const ORCA_UPDATE_TIMEOUT_MS = 15_000
const KILL_GRACE_MS = 1_000
const WIN_PROBE_TIMEOUT_MS = 4_000

export type OrcaPluginHost = 'windows-wsl'

export interface OrcaWslOptions {
  wslMount?: string | null
  wslDistro?: string
  winExec?: WindowsExec
  /** WHY: hot CLI post-command checks scan C:\Users first to stay zero-subprocess when not installed (ADR-0119). */
  fast?: boolean
}

export interface InstalledOrcaPlugin {
  installed: boolean
  version?: string | null
  contentHash?: string
  sourceKind?: string
  sourcePath?: string
  host?: OrcaPluginHost
}

export interface OrcaPluginUpdatePlan {
  installed: string | null
  target: string
  outdated: boolean
  command: string
  canRun: boolean
  sourceMoved?: boolean
  reason?: string
}

export interface OrcaPluginGrantCapability {
  kind: string
  description?: string
}

export interface OrcaPluginGrantContribution {
  kind: string
  name: string
  detail?: string
}

export interface OrcaPluginGrants {
  execution?: string
  executionDescription?: string
  capabilities: OrcaPluginGrantCapability[]
  contributions?: OrcaPluginGrantContribution[]
}

export interface OrcaPluginGrowth {
  execution?: string
  capabilities?: string[]
  contributions?: string[]
}

export interface OrcaPluginApprovalInfo {
  pluginKey?: string
  version?: string
  sourcePath?: string
  approvalFingerprint?: string
  grants?: OrcaPluginGrants
  growth?: OrcaPluginGrowth
  repositoryMoved?: { from: string; to: string }
  why?: string
  details?: string
}

export interface OrcaPluginStatus {
  installed: boolean
  version?: string | null
  outdated: boolean
  sourceMoved?: boolean
  orcaAvailable?: boolean
  installCommand?: string
  updateCommand?: string
}

export interface OrcaPluginRefreshResult {
  status: 'not-installed' | 'updated' | 'up-to-date' | 'source-moved' | 'approval-required' | 'failed'
  version?: string
  message?: string
  command?: string
  details?: string
}

export interface OrcaPluginActionResult {
  status:
    | 'approval-required'
    | 'installed'
    | 'already-installed'
    | 'updated'
    | 'up-to-date'
    | 'uninstalled'
    | 'not-installed'
    | 'source-moved'
    | 'failed'
  version?: string
  message: string
  command?: string
  approveCommand?: string
  approval?: OrcaPluginApprovalInfo
  details?: string
}

export interface OrcaPluginOpenResult {
  opened: boolean
  message?: string
}

let cachedKernelWsl: boolean | undefined
let cachedWslDistro: string | null | undefined

function kernelIsWsl(): boolean {
  if (cachedKernelWsl !== undefined) return cachedKernelWsl
  if (process.platform !== 'linux') {
    cachedKernelWsl = false
    return false
  }
  try {
    cachedKernelWsl = /microsoft/i.test(readFileSync('/proc/sys/kernel/osrelease', 'utf8'))
  } catch {
    cachedKernelWsl = false
  }
  return cachedKernelWsl
}

/** WHY: detects WSL only for the real HOME unless a test injects `wslMount`, so fake-HOME tests never touch `/mnt` (ADR-0119). */
export function resolveWslMount(
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
  opts: { wslMount?: string | null } = {},
): string | undefined {
  if (opts.wslMount !== undefined) return opts.wslMount || undefined
  if (platform !== 'linux') return undefined
  if (home !== homedir()) return undefined
  return env.WSL_DISTRO_NAME || env.WSL_INTEROP || kernelIsWsl() ? '/mnt' : undefined
}

const defaultWinExec: WindowsExec = (file, args) =>
  new Promise((resolve) => {
    let stdout = ''
    let settled = false
    const finish = (code: number) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout })
    }
    const child = spawn(file, [...args], { stdio: ['ignore', 'pipe', 'ignore'] })
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      finish(124)
    }, WIN_PROBE_TIMEOUT_MS)
    timer.unref()
    child.stdout.on('data', (b: Buffer) => {
      if (stdout.length < 16 * 1024) stdout += b.toString('utf8')
    })
    child.once('error', () => finish(127))
    child.once('close', (code) => finish(code ?? 1))
  })

/** Converts a Windows WSL UNC path (`\\wsl.localhost\<distro>\...`) back to a Linux path when the distro matches (ADR-0119). */
export function wslUncToLinux(pathStr: string, distro?: string): string | null {
  const m = WSL_UNC_RE.exec(pathStr.trim())
  if (!m) return null
  const found = m[1]!
  if (distro && found.toLowerCase() !== distro.toLowerCase()) return null
  const rest = m[2]!.replace(/\\+/g, '/').replace(/^\/+/, '')
  return `/${rest}`
}

/** Converts an absolute Linux path to the Windows UNC path Windows Orca Desktop expects (ADR-0119). */
export function linuxToWslUnc(linuxPath: string, distro: string): string {
  const clean = linuxPath.replace(/^\/+/, '').replace(/\/+/g, '\\')
  return `\\\\wsl.localhost\\${distro}\\${clean}`
}

/** Resolves the active WSL distribution name from env or `wslpath -w /` (ADR-0119). */
export async function resolveWslDistro(
  env: Env,
  opts: { wslDistro?: string; winExec?: WindowsExec } = {},
): Promise<string | undefined> {
  if (opts.wslDistro) return opts.wslDistro
  const fromEnv = env.WSL_DISTRO_NAME?.trim()
  if (fromEnv) return fromEnv
  if (!opts.winExec && cachedWslDistro !== undefined) return cachedWslDistro ?? undefined
  const exec = opts.winExec ?? defaultWinExec
  const r = await exec('wslpath', ['-w', '/']).catch(() => null)
  const parsed =
    r?.code === 0 ? /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)/i.exec(r.stdout.trim())?.[1] : undefined
  if (!opts.winExec) cachedWslDistro = parsed ?? null
  return parsed
}

/** Where Orca keeps installed plugins for this user, honoring `ORCA_USER_DATA_PATH` and per-OS defaults (ADR-0119). */
export function orcaPluginsDir(home: string, env: Env, platform: NodeJS.Platform = process.platform): string {
  const override = env.ORCA_USER_DATA_PATH?.trim()
  if (override) return join(override, 'plugins')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'orca', 'plugins')
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'orca', 'plugins')
  // WHY: Orca 1.4.295 on Linux stores user data under $XDG_CONFIG_HOME/orca (~/.config/orca), not XDG_DATA_HOME.
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'orca', 'plugins')
}

async function readPluginInDir(pluginsDir: string, host?: OrcaPluginHost): Promise<InstalledOrcaPlugin> {
  const pluginRoot = join(pluginsDir, ORCA_PLUGIN_KEY)
  const currentRaw = await readFile(join(pluginRoot, 'current'), 'utf8').catch(() => null)
  const contentHash = currentRaw?.trim()
  if (!contentHash || !HASH_RE.test(contentHash)) return { installed: false }
  const manifestRaw = await readFile(join(pluginRoot, contentHash, 'orca-plugin.json'), 'utf8').catch(
    () => null,
  )
  let version: string | null = null
  if (manifestRaw) {
    try {
      const parsed = JSON.parse(manifestRaw) as { version?: unknown }
      if (typeof parsed.version === 'string' && parsed.version.trim()) version = parsed.version.trim()
    } catch {
      // WHY: an unreadable manifest still proves the plugin directory is installed (ADR-0119).
    }
  }
  let sourceKind: string | undefined
  let sourcePath: string | undefined
  const lockRaw = await readFile(join(pluginsDir, 'plugins.lock.json'), 'utf8').catch(() => null)
  if (lockRaw) {
    try {
      const lock = JSON.parse(lockRaw) as {
        plugins?: Record<string, { source?: { kind?: unknown; path?: unknown } }>
      }
      const src = lock.plugins?.[ORCA_PLUGIN_KEY]?.source
      if (typeof src?.kind === 'string') sourceKind = src.kind
      if (typeof src?.path === 'string') sourcePath = src.path
    } catch {
      // WHY: lockfile metadata is optional; missing lockfile falls back to version-only detection (ADR-0119).
    }
  }
  return {
    installed: true,
    version,
    contentHash,
    ...(sourceKind ? { sourceKind } : {}),
    ...(sourcePath ? { sourcePath } : {}),
    ...(host ? { host } : {}),
  }
}

async function scanWindowsPluginDirs(mount: string): Promise<string[]> {
  const usersDir = join(mount, 'c', 'Users')
  const entries = await readdir(usersDir).catch(() => [] as string[])
  const hits: string[] = []
  for (const user of entries) {
    if (WIN_SYSTEM_USERS.has(user.toLowerCase())) continue
    const pluginsDir = join(usersDir, user, 'AppData', 'Roaming', 'orca', 'plugins')
    const cur = await readFile(join(pluginsDir, ORCA_PLUGIN_KEY, 'current'), 'utf8').catch(() => null)
    if (cur && HASH_RE.test(cur.trim())) hits.push(pluginsDir)
  }
  return hits
}

async function windowsOrcaPluginsDir(mount: string, opts: OrcaWslOptions): Promise<string | null> {
  if (opts.fast && !opts.winExec) {
    const hits = await scanWindowsPluginDirs(mount)
    if (hits.length === 0) return null
  }
  const asked = await askWindowsDirs(opts.winExec ?? defaultWinExec, mount)
  if (asked?.appData?.unix) return join(asked.appData.unix, 'orca', 'plugins')
  const hits = await scanWindowsPluginDirs(mount)
  return hits.length === 1 ? hits[0]! : null
}

/** Reads the installed `local.sideby-sessions` plugin metadata directly from disk without spawning Orca (ADR-0119). */
export async function readInstalledOrcaPlugin(
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
  opts: OrcaWslOptions = {},
): Promise<InstalledOrcaPlugin> {
  const nativeDir = orcaPluginsDir(home, env, platform)
  const native = await readPluginInDir(nativeDir)
  if (native.installed) return native
  const mount = resolveWslMount(home, env, platform, opts)
  // WHY: Orca terminals/orcad may set ORCA_USER_DATA_PATH=~/.orca while Desktop stores plugins in the OS default dir; on a real WSL orcad host plugins live in Windows Orca instead (ADR-0119).
  if (env.ORCA_USER_DATA_PATH?.trim() && !(mount && env.ORCA_WSL_ORCAD_HOST === '1')) {
    const defaultDir = orcaPluginsDir(home, { ...env, ORCA_USER_DATA_PATH: undefined }, platform)
    if (defaultDir !== nativeDir) {
      const fallback = await readPluginInDir(defaultDir)
      if (fallback.installed) return fallback
    }
  }
  if (!mount) return native
  const winDir = await windowsOrcaPluginsDir(mount, opts)
  if (!winDir) return { installed: false }
  return readPluginInDir(winDir, 'windows-wsl')
}

/** True when an installed Orca plugin carries an older (or missing) version than `currentVersion` (ADR-0119). */
export function isOrcaPluginOutdated(installed: InstalledOrcaPlugin, currentVersion: string): boolean {
  if (!installed.installed) return false
  if (!installed.version) return true
  if (installed.version === currentVersion) return false
  const cmp = compareVersions(installed.version, currentVersion)
  return cmp !== null ? cmp < 0 : true
}

async function normalizedPath(p: string): Promise<string> {
  return realpath(p).catch(() => p)
}

function quoteInstallPath(
  p: string,
  preferSingle: boolean,
  platform: NodeJS.Platform = process.platform,
): string {
  if (preferSingle && !p.includes("'")) return `'${p}'`
  if (platform === 'win32' && !p.includes('"')) return `"${p}"`
  return JSON.stringify(p)
}

function cliNameFor(platform: NodeJS.Platform, host?: OrcaPluginHost): string {
  if (host === 'windows-wsl' || platform === 'win32') return 'orca.exe'
  return platform === 'linux' ? 'orca-ide' : 'orca'
}

function normalizeWinCompare(p: string): string {
  return p.replace(/\\+/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** Checks whether a local-path install points at a different resolved `mods/orca` folder than `packageDir` (ADR-0119). */
export async function orcaPluginSourceMismatch(
  installed: InstalledOrcaPlugin,
  packageDir: string | undefined,
  opts: { env?: Env; platform?: NodeJS.Platform; wslDistro?: string; winExec?: WindowsExec } = {},
): Promise<{ expected: string; recorded: string } | null> {
  if (!installed.installed || !packageDir) return null
  if (installed.sourceKind && installed.sourceKind !== 'local-path') return null
  if (!installed.sourcePath) return null
  const expectedLinux = await normalizedPath(join(packageDir, 'mods', 'orca'))
  if (installed.host === 'windows-wsl') {
    const distro = await resolveWslDistro(opts.env ?? {}, opts)
    const recordedLinux = wslUncToLinux(installed.sourcePath, distro)
    const recordedNorm = recordedLinux ? await normalizedPath(recordedLinux) : installed.sourcePath
    if (recordedNorm === expectedLinux) return null
    const expectedShown = distro ? linuxToWslUnc(expectedLinux, distro) : expectedLinux
    return { expected: expectedShown, recorded: installed.sourcePath }
  }
  const recorded = await normalizedPath(installed.sourcePath)
  const same =
    (opts.platform ?? process.platform) === 'win32'
      ? normalizeWinCompare(recorded) === normalizeWinCompare(expectedLinux)
      : recorded === expectedLinux
  return same ? null : { expected: expectedLinux, recorded }
}

/** Builds the ready-to-run `plugin install` command for this OS and package directory, without `--approve` (ADR-0119). */
export async function orcaPluginInstallCommand(
  packageDir: string,
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
  opts: OrcaWslOptions = {},
): Promise<string> {
  const modsDir = await normalizedPath(join(packageDir, 'mods', 'orca'))
  const mount = resolveWslMount(home, env, platform, opts)
  if (mount) {
    const distro = await resolveWslDistro(env, opts)
    if (distro) return `orca.exe plugin install ${quoteInstallPath(linuxToWslUnc(modsDir, distro), true)}`
  }
  const cli = cliNameFor(platform)
  return `${cli} plugin install ${quoteInstallPath(modsDir, false, platform)}`
}

async function detectOrcaAvailable(
  home: string,
  env: Env,
  platform: NodeJS.Platform,
  opts: OrcaWslOptions,
): Promise<boolean> {
  if (platform === 'darwin') {
    if (await which('orca', env)) return true
    return isExecutableFile(ORCA_APP_CLI)
  }
  if (platform === 'win32') {
    return Boolean(await resolveOrcaCli(env, platform))
  }
  if (platform === 'linux') {
    const mount = resolveWslMount(home, env, platform, opts)
    if (mount) {
      if (await which('orca.exe', env)) return true
      if (opts.fast && !opts.winExec) {
        const usersDir = join(mount, 'c', 'Users')
        const users = await readdir(usersDir).catch(() => [] as string[])
        for (const user of users) {
          if (WIN_SYSTEM_USERS.has(user.toLowerCase())) continue
          const cli = join(
            usersDir,
            user,
            'AppData',
            'Local',
            'Programs',
            'orca',
            'resources',
            'bin',
            'orca.exe',
          )
          if (await isExecutableFile(cli)) return true
        }
      } else if (await resolveWindowsOrcaCliFromWsl(env, mount, opts.winExec)) {
        return true
      }
    }
    return Boolean(await which('orca-ide', env))
  }
  return false
}

/** Summarizes the Orca plugin's installed state, drift, and ready-to-run install/update command (ADR-0119). */
export async function orcaPluginStatus(
  home: string,
  env: Env,
  currentVersion: string,
  opts: { platform?: NodeJS.Platform; packageDir?: string } & OrcaWslOptions = {},
): Promise<OrcaPluginStatus> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform, opts)
  if (!installed.installed) {
    const [installCommand, orcaAvailable] = await Promise.all([
      opts.packageDir
        ? orcaPluginInstallCommand(opts.packageDir, home, env, platform, opts)
        : Promise.resolve(undefined),
      detectOrcaAvailable(home, env, platform, opts),
    ])
    return {
      installed: false,
      outdated: false,
      orcaAvailable,
      ...(installCommand ? { installCommand } : {}),
    }
  }
  const outdated = isOrcaPluginOutdated(installed, currentVersion)
  const mismatch = await orcaPluginSourceMismatch(installed, opts.packageDir, {
    env,
    platform,
    ...(opts.wslDistro ? { wslDistro: opts.wslDistro } : {}),
    ...(opts.winExec ? { winExec: opts.winExec } : {}),
  })
  const cli = cliNameFor(platform, installed.host)
  if (mismatch) {
    return {
      installed: true,
      version: installed.version ?? null,
      outdated,
      sourceMoved: true,
      orcaAvailable: true,
      installCommand: `${cli} plugin install ${quoteInstallPath(mismatch.expected, installed.host === 'windows-wsl', platform)}`,
    }
  }
  return {
    installed: true,
    version: installed.version ?? null,
    outdated,
    orcaAvailable: true,
    ...(outdated ? { updateCommand: `${cli} plugin update ${ORCA_PLUGIN_KEY}` } : {}),
  }
}

/** Builds the Orca plugin portion of an Update plan; null when the plugin is not installed (ADR-0119). */
export async function orcaPluginUpdatePlan(
  home: string,
  target: string,
  env: Env,
  opts: { platform?: NodeJS.Platform; packageDir?: string } & OrcaWslOptions = {},
): Promise<OrcaPluginUpdatePlan | null> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform, opts)
  if (!installed.installed) return null
  const mismatch = await orcaPluginSourceMismatch(installed, opts.packageDir, {
    env,
    platform,
    ...(opts.wslDistro ? { wslDistro: opts.wslDistro } : {}),
    ...(opts.winExec ? { winExec: opts.winExec } : {}),
  })
  const outdated = isOrcaPluginOutdated(installed, target)
  const cli = cliNameFor(platform, installed.host)
  if (mismatch) {
    const installCmd = `${cli} plugin install ${quoteInstallPath(mismatch.expected, installed.host === 'windows-wsl', platform)}`
    return {
      installed: installed.version ?? null,
      target,
      outdated,
      command: installCmd,
      canRun: false,
      sourceMoved: true,
      reason: `installed from ${mismatch.recorded} instead of ${mismatch.expected}; reinstall from Orca and review permissions`,
    }
  }
  return {
    installed: installed.version ?? null,
    target,
    outdated,
    command: `${cli} plugin update ${ORCA_PLUGIN_KEY}`,
    canRun: true,
  }
}

function parseJsonObject(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  try {
    const raw: unknown = JSON.parse(trimmed)
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function formatApprovalDetails(data: Record<string, unknown> | undefined): string | undefined {
  if (!data) return undefined
  const parts: string[] = []
  const update = data.update as
    | {
        growth?: { capabilities?: unknown[]; execution?: unknown; contributions?: unknown[] }
        repositoryMoved?: { from?: unknown; to?: unknown }
      }
    | undefined
  const moved = update?.repositoryMoved
  if (typeof moved?.from === 'string' && typeof moved?.to === 'string') {
    parts.push(`source moved: ${moved.from} -> ${moved.to}`)
  }
  const growth = update?.growth
  if (growth) {
    if (typeof growth.execution === 'string' && growth.execution) {
      parts.push(`new execution level: ${growth.execution}`)
    }
    if (Array.isArray(growth.capabilities) && growth.capabilities.length) {
      const caps = growth.capabilities
        .map((c) =>
          typeof c === 'string'
            ? c
            : typeof (c as { kind?: unknown })?.kind === 'string'
              ? (c as { kind: string }).kind
              : '',
        )
        .filter(Boolean)
      if (caps.length) parts.push(`new capabilities: ${caps.join(', ')}`)
    }
    if (Array.isArray(growth.contributions) && growth.contributions.length) {
      const contribs = growth.contributions
        .map((c) => {
          const obj = c as { kind?: unknown; name?: unknown }
          return typeof obj?.kind === 'string' && typeof obj?.name === 'string'
            ? `${obj.kind} "${obj.name}"`
            : ''
        })
        .filter(Boolean)
      if (contribs.length) parts.push(`new contributions: ${contribs.join(', ')}`)
    }
  }
  const grants = data.grants as
    | { execution?: unknown; capabilities?: { kind?: unknown; description?: unknown }[] }
    | undefined
  if (grants) {
    const capKinds = Array.isArray(grants.capabilities)
      ? grants.capabilities.map((c) => (typeof c?.kind === 'string' ? c.kind : '')).filter(Boolean)
      : []
    const access = [typeof grants.execution === 'string' ? grants.execution : '', ...capKinds].filter(Boolean)
    if (access.length) parts.push(`access granted: ${access.join(', ')}`)
  }
  if (typeof data.why === 'string' && data.why.trim()) parts.push(data.why.trim())
  return parts.length ? parts.join('; ') : undefined
}

function parseApprovalData(data: Record<string, unknown> | undefined): OrcaPluginApprovalInfo {
  if (!data) return {}
  const fp =
    typeof data.approvalFingerprint === 'string' && APPROVE_FP_RE.test(data.approvalFingerprint.trim())
      ? data.approvalFingerprint.trim()
      : undefined
  const pluginKey =
    typeof data.pluginKey === 'string' && data.pluginKey.trim() ? data.pluginKey.trim() : undefined
  const version = typeof data.version === 'string' && data.version.trim() ? data.version.trim() : undefined
  const srcObj = data.source as { path?: unknown } | undefined
  const sourcePath = typeof srcObj?.path === 'string' && srcObj.path.trim() ? srcObj.path.trim() : undefined
  const grantsRaw = data.grants as
    | {
        execution?: unknown
        executionDescription?: unknown
        capabilities?: unknown[]
        contributions?: unknown[]
      }
    | undefined
  let grants: OrcaPluginGrants | undefined
  if (grantsRaw && typeof grantsRaw === 'object') {
    const capabilities: OrcaPluginGrantCapability[] = []
    if (Array.isArray(grantsRaw.capabilities)) {
      for (const c of grantsRaw.capabilities) {
        if (typeof c === 'string' && c.trim()) capabilities.push({ kind: c.trim() })
        else if (c && typeof c === 'object' && typeof (c as { kind?: unknown }).kind === 'string') {
          const obj = c as { kind: string; description?: unknown }
          capabilities.push({
            kind: obj.kind.trim(),
            ...(typeof obj.description === 'string' && obj.description.trim()
              ? { description: obj.description.trim() }
              : {}),
          })
        }
      }
    }
    const contributions: OrcaPluginGrantContribution[] = []
    if (Array.isArray(grantsRaw.contributions)) {
      for (const c of grantsRaw.contributions) {
        if (!c || typeof c !== 'object') continue
        const obj = c as { kind?: unknown; name?: unknown; detail?: unknown }
        if (typeof obj.kind === 'string' && typeof obj.name === 'string') {
          contributions.push({
            kind: obj.kind.trim(),
            name: obj.name.trim(),
            ...(typeof obj.detail === 'string' && obj.detail.trim() ? { detail: obj.detail.trim() } : {}),
          })
        }
      }
    }
    const execution =
      typeof grantsRaw.execution === 'string' && grantsRaw.execution.trim()
        ? grantsRaw.execution.trim()
        : undefined
    const executionDescription =
      typeof grantsRaw.executionDescription === 'string' && grantsRaw.executionDescription.trim()
        ? grantsRaw.executionDescription.trim()
        : undefined
    if (execution || capabilities.length || contributions.length) {
      grants = {
        ...(execution ? { execution } : {}),
        ...(executionDescription ? { executionDescription } : {}),
        capabilities,
        ...(contributions.length ? { contributions } : {}),
      }
    }
  }
  const updateRaw = data.update as
    | {
        growth?: { execution?: unknown; capabilities?: unknown[]; contributions?: unknown[] }
        repositoryMoved?: { from?: unknown; to?: unknown }
      }
    | undefined
  let growth: OrcaPluginGrowth | undefined
  if (updateRaw?.growth) {
    const g = updateRaw.growth
    const execLvl = typeof g.execution === 'string' && g.execution.trim() ? g.execution.trim() : undefined
    const caps = Array.isArray(g.capabilities)
      ? g.capabilities
          .map((c) =>
            typeof c === 'string'
              ? c.trim()
              : typeof (c as { kind?: unknown })?.kind === 'string'
                ? (c as { kind: string }).kind.trim()
                : '',
          )
          .filter(Boolean)
      : []
    const contribs = Array.isArray(g.contributions)
      ? g.contributions
          .map((c) => {
            const obj = c as { kind?: unknown; name?: unknown }
            return typeof obj?.kind === 'string' && typeof obj?.name === 'string'
              ? `${obj.kind} "${obj.name}"`
              : ''
          })
          .filter(Boolean)
      : []
    if (execLvl || caps.length || contribs.length) {
      growth = {
        ...(execLvl ? { execution: execLvl } : {}),
        ...(caps.length ? { capabilities: caps } : {}),
        ...(contribs.length ? { contributions: contribs } : {}),
      }
    }
  }
  const movedRaw = updateRaw?.repositoryMoved
  const repositoryMoved =
    typeof movedRaw?.from === 'string' && typeof movedRaw?.to === 'string'
      ? { from: movedRaw.from, to: movedRaw.to }
      : undefined
  const why = typeof data.why === 'string' && data.why.trim() ? data.why.trim() : undefined
  const details = formatApprovalDetails(data)
  return {
    ...(pluginKey ? { pluginKey } : {}),
    ...(version ? { version } : {}),
    ...(sourcePath ? { sourcePath } : {}),
    ...(fp ? { approvalFingerprint: fp } : {}),
    ...(grants ? { grants } : {}),
    ...(growth ? { growth } : {}),
    ...(repositoryMoved ? { repositoryMoved } : {}),
    ...(why ? { why } : {}),
    ...(details ? { details } : {}),
  }
}

export function isValidOrcaApproveFingerprint(fp: string): boolean {
  return APPROVE_FP_RE.test(fp.trim())
}

/** Parses `orca plugin update local.sideby-sessions --json` output into a structured refresh result (ADR-0119). */
export function parseOrcaPluginUpdateOutput(
  code: number,
  stdout: string,
  stderr = '',
  cliName = 'orca',
): OrcaPluginRefreshResult {
  const updateCmd = `${cliName} plugin update ${ORCA_PLUGIN_KEY}`
  // WHY: parse stdout independently so stray warnings on stderr never corrupt Orca's JSON response.
  const parsed = parseJsonObject(stdout) ?? parseJsonObject(stderr)
  if (code === 0 && parsed?.ok === true) {
    const res = parsed.result as { version?: unknown; status?: unknown; updated?: unknown } | undefined
    const version = typeof res?.version === 'string' && res.version ? res.version : undefined
    const upToDate = res?.status === 'up-to-date' || res?.updated === false
    if (upToDate) {
      return {
        status: 'up-to-date',
        ...(version ? { version } : {}),
        message: version
          ? `Orca sideby-sessions plugin is already at ${version}`
          : 'Orca sideby-sessions plugin is already up to date',
      }
    }
    return {
      status: 'updated',
      ...(version ? { version } : {}),
      message: version
        ? `updated the Orca sideby-sessions plugin to ${version}`
        : 'updated the Orca sideby-sessions plugin',
    }
  }
  const errObj = parsed?.error as
    | { code?: unknown; message?: unknown; data?: Record<string, unknown> }
    | undefined
  const errCode = typeof errObj?.code === 'string' ? errObj.code : ''
  if (code === 3 || errCode === 'approval_required' || errCode === 'approval_stale') {
    const data = errObj?.data
    // WHY: construct `--approve` only from a validated fingerprint rather than executing arbitrary text from CLI output.
    const fp =
      typeof data?.approvalFingerprint === 'string' && APPROVE_FP_RE.test(data.approvalFingerprint.trim())
        ? data.approvalFingerprint.trim()
        : undefined
    const command = fp ? `${updateCmd} --approve ${fp}` : updateCmd
    const details = formatApprovalDetails(data)
    const msg = details
      ? `Orca sideby-sessions plugin needs approval (${details}); review and run: ${command}`
      : `Orca sideby-sessions plugin needs approval before updating; review permissions and run: ${command}`
    return {
      status: 'approval-required',
      command,
      ...(details ? { details } : {}),
      message: msg,
    }
  }
  const detail =
    (typeof errObj?.message === 'string' && errObj.message.trim().split('\n')[0]) ||
    stderr.trim().split('\n')[0] ||
    stdout.trim().split('\n')[0] ||
    `exit ${code}`
  return {
    status: 'failed',
    message: `could not update the Orca sideby-sessions plugin (${detail}); run \`${updateCmd}\` yourself`,
  }
}

async function isExecutableFile(p: string): Promise<boolean> {
  return (
    (await stat(p).then(
      (s) => s.isFile(),
      () => false,
    )) &&
    (await access(p, constants.X_OK).then(
      () => true,
      () => false,
    ))
  )
}

async function resolveWindowsOrcaCliFromWsl(
  env: Env,
  mount: string | undefined,
  winExec?: WindowsExec,
): Promise<string | null> {
  const onPath = await which('orca.exe', env)
  if (onPath) return onPath
  if (!mount) return null
  const asked = await askWindowsDirs(winExec ?? defaultWinExec, mount)
  if (asked?.localAppData?.unix) {
    const candidate = join(asked.localAppData.unix, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
    if (await isExecutableFile(candidate)) return candidate
    return null
  }
  const usersDir = join(mount, 'c', 'Users')
  const users = await readdir(usersDir).catch(() => [] as string[])
  const hits: string[] = []
  for (const user of users) {
    if (WIN_SYSTEM_USERS.has(user.toLowerCase())) continue
    const candidate = join(
      usersDir,
      user,
      'AppData',
      'Local',
      'Programs',
      'orca',
      'resources',
      'bin',
      'orca.exe',
    )
    if (await isExecutableFile(candidate)) hits.push(candidate)
  }
  return hits.length === 1 ? hits[0]! : null
}

/** Resolves the Orca desktop CLI, preferring `orca-ide` on native Linux and `orca.exe` for Windows Orca from WSL (ADR-0119). */
export async function resolveOrcaCli(
  env: Env,
  platform: NodeJS.Platform = process.platform,
  opts: { windowsFromWsl?: boolean; wslMount?: string | null; winExec?: WindowsExec } = {},
): Promise<string | null> {
  if (platform === 'linux') {
    if (opts.windowsFromWsl) {
      return resolveWindowsOrcaCliFromWsl(env, opts.wslMount || undefined, opts.winExec)
    }
    return which('orca-ide', env)
  }
  if (platform === 'win32') {
    const exeOnPath = (await which('orca.exe', env)) ?? (await which('orca', env))
    if (exeOnPath) return exeOnPath
    if (env.LOCALAPPDATA) {
      const candidate = join(env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
      if (await isExecutableFile(candidate)) return candidate
    }
    return (await which('orca-ide.exe', env)) ?? (await which('orca-ide', env))
  }
  const onPath = await which('orca', env)
  if (onPath) return onPath
  if (platform === 'darwin') {
    try {
      await access(ORCA_APP_CLI, constants.X_OK)
      return ORCA_APP_CLI
    } catch {
      return null
    }
  }
  return null
}

function localOrcaEnv(env: Env, windowsFromWsl?: boolean): NodeJS.ProcessEnv {
  // WHY: strip remote-pairing env vars so local plugin refreshes never target a paired remote Orca host (ADR-0119).
  const { ORCA_ENVIRONMENT: _env, ORCA_PAIRING_CODE: _code, ...rest } = env
  if (!windowsFromWsl) return rest as NodeJS.ProcessEnv
  const { ORCA_USER_DATA_PATH: _udp, ORCA_USER_DATA: _ud, ...winRest } = rest
  return winRest as NodeJS.ProcessEnv
}

/** Runs Orca with a bounded SIGTERM -> SIGKILL timeout so stubborn subprocesses exit before releasing locks (ADR-0119). */
export function runOrcaPluginUpdate(
  bin: string,
  args: readonly string[],
  env: Env,
  opts: { timeoutMs?: number; graceMs?: number; windowsFromWsl?: boolean } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const timeoutMs = opts.timeoutMs ?? ORCA_UPDATE_TIMEOUT_MS
  const graceMs = opts.graceMs ?? KILL_GRACE_MS
  return new Promise((resolve) => {
    let settled = false
    let timedOut = false
    let stdout = ''
    let stderr = ''
    const child = spawn(bin, [...args], {
      env: localOrcaEnv(env, opts.windowsFromWsl),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let killTimer: NodeJS.Timeout | undefined
    let forceTimer: NodeJS.Timeout | undefined
    const finish = (code: number) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      clearTimeout(forceTimer)
      resolve({ code, stdout, stderr })
    }
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      killTimer = setTimeout(() => child.kill('SIGKILL'), graceMs)
      killTimer.unref()
      // WHY: keep waiting until SIGKILL closes pipes (or a short final backstop) before releasing install locks.
      forceTimer = setTimeout(() => finish(124), graceMs + 500)
      forceTimer.unref()
    }, timeoutMs)
    timer.unref()
    child.stdout.on('data', (b: Buffer) => {
      if (stdout.length < 256 * 1024) stdout += b.toString('utf8')
    })
    child.stderr.on('data', (b: Buffer) => {
      if (stderr.length < 256 * 1024) stderr += b.toString('utf8')
    })
    child.once('error', (err) => {
      stderr += err.message
      finish(127)
    })
    child.once('close', (code) => finish(timedOut ? 124 : (code ?? 1)))
  })
}

/**
 * Refreshes an installed Orca `local.sideby-sessions` plugin without ever passing `--approve` (ADR-0119).
 * Returns `not-installed` with zero subprocesses when the plugin is absent on disk, and `source-moved` when Orca
 * still points at a different resolved `mods/orca` directory than `packageDir`.
 */
export async function refreshOrcaPlugin(
  home: string,
  env: Env,
  opts: {
    platform?: NodeJS.Platform
    packageDir?: string
    targetVersion?: string
    findOrca?: (env: Env) => Promise<string | null>
    exec?: (
      file: string,
      args: readonly string[],
      env: Env,
    ) => Promise<{ code: number; stdout?: string; stderr?: string; output?: string }>
  } & OrcaWslOptions = {},
): Promise<OrcaPluginRefreshResult> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform, opts)
  if (!installed.installed) return { status: 'not-installed' }
  const windowsFromWsl = installed.host === 'windows-wsl'
  const cliName = cliNameFor(platform, installed.host)
  const mismatch = await orcaPluginSourceMismatch(installed, opts.packageDir, {
    env,
    platform,
    ...(opts.wslDistro ? { wslDistro: opts.wslDistro } : {}),
    ...(opts.winExec ? { winExec: opts.winExec } : {}),
  })
  if (mismatch) {
    const command = `${cliName} plugin install ${quoteInstallPath(mismatch.expected, windowsFromWsl, platform)}`
    const details = `source moved: ${mismatch.recorded} -> ${mismatch.expected}`
    return {
      status: 'source-moved',
      command,
      details,
      message: `Orca sideby-sessions plugin still points to ${mismatch.recorded} instead of ${mismatch.expected}; review permissions and run: ${command}`,
    }
  }
  const mount = resolveWslMount(home, env, platform, opts)
  const bin = await (opts.findOrca
    ? opts.findOrca(env)
    : resolveOrcaCli(env, platform, {
        windowsFromWsl,
        ...(mount ? { wslMount: mount } : {}),
        ...(opts.winExec ? { winExec: opts.winExec } : {}),
      }))
  if (!bin) {
    return {
      status: 'failed',
      message: `Orca CLI was not found; run \`${cliName} plugin update ${ORCA_PLUGIN_KEY}\` once Orca is installed`,
    }
  }
  const run =
    opts.exec ??
    ((file: string, args: readonly string[], runEnv: Env) =>
      runOrcaPluginUpdate(file, args, runEnv, { windowsFromWsl }))
  const r = await run(bin, ['plugin', 'update', ORCA_PLUGIN_KEY, '--json'], env).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
  }))
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const parsed = parseOrcaPluginUpdateOutput(r.code, out, r.stderr ?? '', cliName)
  if (parsed.status === 'updated' || parsed.status === 'up-to-date') {
    const after = await readInstalledOrcaPlugin(home, env, platform, opts)
    const afterVersion = parsed.version ?? after.version ?? undefined
    if (
      opts.targetVersion &&
      isOrcaPluginOutdated({ installed: true, version: afterVersion ?? null }, opts.targetVersion)
    ) {
      return {
        status: 'failed',
        message: `Orca sideby-sessions plugin is still at ${afterVersion ?? 'an unknown version'} (expected ${opts.targetVersion}); check its installed source with \`${cliName} plugin list\``,
      }
    }
    if (parsed.status === 'updated' && installed.contentHash && after.contentHash === installed.contentHash) {
      return {
        status: 'up-to-date',
        ...(afterVersion ? { version: afterVersion } : {}),
        message: afterVersion
          ? `Orca sideby-sessions plugin is already at ${afterVersion}`
          : 'Orca sideby-sessions plugin is already up to date',
      }
    }
  }
  return parsed
}

export interface OrcaPluginExecOptions extends OrcaWslOptions {
  platform?: NodeJS.Platform
  packageDir?: string
  targetVersion?: string
  fingerprint?: string
  findOrca?: (env: Env) => Promise<string | null>
  exec?: (
    file: string,
    args: readonly string[],
    env: Env,
  ) => Promise<{ code: number; stdout?: string; stderr?: string; output?: string }>
}

function firstErrorDetail(
  errObj: { code?: unknown; message?: unknown } | undefined,
  code: number,
  stdout: string,
  stderr: string,
): string {
  const errCode = typeof errObj?.code === 'string' ? errObj.code : ''
  const base =
    (typeof errObj?.message === 'string' && errObj.message.trim().split('\n')[0]) ||
    stderr.trim().split('\n')[0] ||
    stdout.trim().split('\n')[0] ||
    `exit ${code}`
  if (errCode === 'plugins_disabled' || /plugins?\s+(?:are|is)\s+(?:disabled|off)/i.test(base)) {
    return `${base} (turn on Plugins in Orca Settings -> Plugins, or run \`orca plugin system on\`)`
  }
  return base
}

async function resolveInstallTarget(
  packageDir: string,
  home: string,
  env: Env,
  platform: NodeJS.Platform,
  opts: OrcaWslOptions,
): Promise<{
  modsDir: string
  targetPath: string
  windowsFromWsl: boolean
  cliName: string
  command: string
  mount?: string
}> {
  const modsDir = await normalizedPath(join(packageDir, 'mods', 'orca'))
  const mount = resolveWslMount(home, env, platform, opts)
  if (mount) {
    const distro = await resolveWslDistro(env, opts)
    if (distro) {
      const targetPath = linuxToWslUnc(modsDir, distro)
      return {
        modsDir,
        targetPath,
        windowsFromWsl: true,
        cliName: 'orca.exe',
        command: `orca.exe plugin install ${quoteInstallPath(targetPath, true)}`,
        mount,
      }
    }
  }
  const cliName = cliNameFor(platform)
  return {
    modsDir,
    targetPath: modsDir,
    windowsFromWsl: false,
    cliName,
    command: `${cliName} plugin install ${quoteInstallPath(modsDir, false, platform)}`,
    ...(mount ? { mount } : {}),
  }
}

async function sourceMatchesModsDir(
  reportedPath: string | undefined,
  modsDir: string,
  windowsFromWsl: boolean,
  platform: NodeJS.Platform,
  env: Env,
  opts: OrcaWslOptions,
): Promise<boolean> {
  if (!reportedPath) return false
  if (windowsFromWsl) {
    const distro = await resolveWslDistro(env, opts)
    if (!distro) return false
    const linux = wslUncToLinux(reportedPath, distro)
    if (!linux) return false
    return (await normalizedPath(linux)) === modsDir
  }
  const norm = await normalizedPath(reportedPath)
  return platform === 'win32' ? normalizeWinCompare(norm) === normalizeWinCompare(modsDir) : norm === modsDir
}

async function validateApprovalTarget(
  data: Record<string, unknown> | undefined,
  approval: OrcaPluginApprovalInfo,
  expectedModsDir: string | undefined,
  windowsFromWsl: boolean,
  platform: NodeJS.Platform,
  env: Env,
  opts: OrcaWslOptions,
): Promise<string | null> {
  if (approval.pluginKey !== ORCA_PLUGIN_KEY) {
    return `refused unexpected Orca plugin key "${approval.pluginKey ?? 'missing'}"`
  }
  const srcObj = data?.source as { kind?: unknown; path?: unknown } | undefined
  const srcKind = typeof srcObj?.kind === 'string' && srcObj.kind.trim() ? srcObj.kind.trim() : undefined
  if (srcKind !== 'local-path') {
    return `refused unexpected Orca plugin source kind "${srcKind ?? 'missing'}"`
  }
  if (!approval.sourcePath) {
    return 'refused Orca plugin approval without a verified source path'
  }
  if (expectedModsDir) {
    const sourceOk = await sourceMatchesModsDir(
      approval.sourcePath,
      expectedModsDir,
      windowsFromWsl,
      platform,
      env,
      opts,
    )
    if (!sourceOk) {
      return `refused mismatched Orca plugin source "${approval.sourcePath}"`
    }
  }
  return null
}

/** WHY: runs `orca plugin install <mods/orca> --json` without `--approve` to read Orca's exact grants and fingerprint (ADR-0119). */
export async function previewOrcaPluginInstall(
  home: string,
  env: Env,
  opts: OrcaPluginExecOptions & { packageDir: string },
): Promise<OrcaPluginActionResult> {
  const platform = opts.platform ?? process.platform
  const target = await resolveInstallTarget(opts.packageDir, home, env, platform, opts)
  const bin = await (opts.findOrca
    ? opts.findOrca(env)
    : resolveOrcaCli(env, platform, {
        windowsFromWsl: target.windowsFromWsl,
        ...(target.mount ? { wslMount: target.mount } : {}),
        ...(opts.winExec ? { winExec: opts.winExec } : {}),
      }))
  if (!bin) {
    return {
      status: 'failed',
      command: target.command,
      message: `Orca CLI was not found; install Orca Desktop and run \`${target.command}\``,
    }
  }
  const run =
    opts.exec ??
    ((file: string, args: readonly string[], runEnv: Env) =>
      runOrcaPluginUpdate(file, args, runEnv, { windowsFromWsl: target.windowsFromWsl }))
  const r = await run(bin, ['plugin', 'install', target.targetPath, '--json'], env).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
  }))
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const errStr = r.stderr ?? ''
  const parsed = parseJsonObject(out) ?? parseJsonObject(errStr)
  if (r.code === 0 && parsed?.ok === true) {
    const res = parsed.result as { version?: unknown } | undefined
    const version = typeof res?.version === 'string' && res.version ? res.version : undefined
    return {
      status: 'already-installed',
      ...(version ? { version } : {}),
      command: target.command,
      message: version
        ? `Orca sideby-sessions plugin is already installed (${version})`
        : 'Orca sideby-sessions plugin is already installed',
    }
  }
  const errObj = parsed?.error as
    | { code?: unknown; message?: unknown; data?: Record<string, unknown> }
    | undefined
  const errCode = typeof errObj?.code === 'string' ? errObj.code : ''
  if (r.code === 3 || errCode === 'approval_required' || errCode === 'approval_stale') {
    const approval = parseApprovalData(errObj?.data)
    const targetErr = await validateApprovalTarget(
      errObj?.data,
      approval,
      target.modsDir,
      target.windowsFromWsl,
      platform,
      env,
      opts,
    )
    if (targetErr) {
      return {
        status: 'failed',
        command: target.command,
        message: targetErr,
      }
    }
    const approveCommand = approval.approvalFingerprint
      ? `${target.command} --approve ${approval.approvalFingerprint}`
      : target.command
    return {
      status: 'approval-required',
      ...(approval.version ? { version: approval.version } : {}),
      command: target.command,
      approveCommand,
      approval,
      ...(approval.details ? { details: approval.details } : {}),
      message: approval.details
        ? `Orca asks you to approve sideby-sessions (${approval.details})`
        : 'Orca asks you to review and approve sideby-sessions before installing',
    }
  }
  const detail = firstErrorDetail(errObj, r.code, out, errStr)
  return {
    status: 'failed',
    command: target.command,
    message: `could not prepare Orca plugin install (${detail})`,
  }
}

/** WHY: installs `local.sideby-sessions` with `--approve <fp>` only after explicit user confirmation (ADR-0119). */
export async function applyOrcaPluginInstall(
  home: string,
  env: Env,
  opts: OrcaPluginExecOptions & { packageDir: string },
): Promise<OrcaPluginActionResult> {
  const platform = opts.platform ?? process.platform
  const target = await resolveInstallTarget(opts.packageDir, home, env, platform, opts)
  let fp = opts.fingerprint?.trim()
  if (fp !== undefined && fp !== '') {
    if (!APPROVE_FP_RE.test(fp)) {
      return {
        status: 'failed',
        command: target.command,
        message: 'invalid Orca approval fingerprint',
      }
    }
  } else {
    const preview = await previewOrcaPluginInstall(home, env, opts)
    if (preview.status === 'already-installed') return preview
    if (preview.status !== 'approval-required' || !preview.approval?.approvalFingerprint) {
      return preview.status === 'failed'
        ? preview
        : {
            status: 'failed',
            command: target.command,
            message: 'Orca did not return a valid approval fingerprint',
          }
    }
    fp = preview.approval.approvalFingerprint
  }
  const bin = await (opts.findOrca
    ? opts.findOrca(env)
    : resolveOrcaCli(env, platform, {
        windowsFromWsl: target.windowsFromWsl,
        ...(target.mount ? { wslMount: target.mount } : {}),
        ...(opts.winExec ? { winExec: opts.winExec } : {}),
      }))
  if (!bin) {
    return {
      status: 'failed',
      command: target.command,
      message: `Orca CLI was not found; install Orca Desktop and run \`${target.command}\``,
    }
  }
  const run =
    opts.exec ??
    ((file: string, args: readonly string[], runEnv: Env) =>
      runOrcaPluginUpdate(file, args, runEnv, { windowsFromWsl: target.windowsFromWsl }))
  const r = await run(bin, ['plugin', 'install', target.targetPath, '--approve', fp, '--json'], env).catch(
    (err: unknown) => ({
      code: 1,
      stdout: '',
      stderr: err instanceof Error ? err.message : String(err),
    }),
  )
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const errStr = r.stderr ?? ''
  const parsed = parseJsonObject(out) ?? parseJsonObject(errStr)
  if (r.code === 0 && parsed?.ok === true) {
    const res = parsed.result as { version?: unknown } | undefined
    const after = await readInstalledOrcaPlugin(home, env, platform, opts)
    const version =
      (typeof res?.version === 'string' && res.version ? res.version : undefined) ??
      after.version ??
      undefined
    return {
      status: 'installed',
      ...(version ? { version } : {}),
      command: target.command,
      message: version
        ? `installed the Orca sideby-sessions plugin (${version})`
        : 'installed the Orca sideby-sessions plugin',
    }
  }
  const errObj = parsed?.error as
    | { code?: unknown; message?: unknown; data?: Record<string, unknown> }
    | undefined
  const errCode = typeof errObj?.code === 'string' ? errObj.code : ''
  if (r.code === 3 || errCode === 'approval_required' || errCode === 'approval_stale') {
    const approval = parseApprovalData(errObj?.data)
    const targetErr = await validateApprovalTarget(
      errObj?.data,
      approval,
      target.modsDir,
      target.windowsFromWsl,
      platform,
      env,
      opts,
    )
    if (targetErr) {
      return {
        status: 'failed',
        command: target.command,
        message: targetErr,
      }
    }
    const approveCommand = approval.approvalFingerprint
      ? `${target.command} --approve ${approval.approvalFingerprint}`
      : target.command
    return {
      status: 'approval-required',
      ...(approval.version ? { version: approval.version } : {}),
      command: target.command,
      approveCommand,
      approval,
      ...(approval.details ? { details: approval.details } : {}),
      message:
        errCode === 'approval_stale'
          ? 'Orca permissions changed while reviewing; review the updated permissions and approve again'
          : 'Orca asks you to review and approve sideby-sessions before installing',
    }
  }
  const detail = firstErrorDetail(errObj, r.code, out, errStr)
  return {
    status: 'failed',
    command: target.command,
    message: `could not install the Orca sideby-sessions plugin (${detail})`,
  }
}

/** WHY: updates `local.sideby-sessions`, passing `--approve <fp>` only when explicitly supplied after user review (ADR-0119). */
export async function applyOrcaPluginUpdate(
  home: string,
  env: Env,
  opts: OrcaPluginExecOptions = {},
): Promise<OrcaPluginActionResult> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform, opts)
  if (!installed.installed) {
    return { status: 'not-installed', message: 'Orca sideby-sessions plugin is not installed' }
  }
  const windowsFromWsl = installed.host === 'windows-wsl'
  const cliName = cliNameFor(platform, installed.host)
  const updateCmd = `${cliName} plugin update ${ORCA_PLUGIN_KEY}`
  const mismatch = await orcaPluginSourceMismatch(installed, opts.packageDir, {
    env,
    platform,
    ...(opts.wslDistro ? { wslDistro: opts.wslDistro } : {}),
    ...(opts.winExec ? { winExec: opts.winExec } : {}),
  })
  if (mismatch) {
    const command = `${cliName} plugin install ${quoteInstallPath(mismatch.expected, windowsFromWsl, platform)}`
    const details = `source moved: ${mismatch.recorded} -> ${mismatch.expected}`
    return {
      status: 'source-moved',
      command,
      details,
      message: `Orca sideby-sessions plugin points to ${mismatch.recorded} instead of ${mismatch.expected}; reinstall to reconnect`,
    }
  }
  const fp = opts.fingerprint?.trim()
  if (fp !== undefined && fp !== '' && !APPROVE_FP_RE.test(fp)) {
    return { status: 'failed', command: updateCmd, message: 'invalid Orca approval fingerprint' }
  }
  const mount = resolveWslMount(home, env, platform, opts)
  const bin = await (opts.findOrca
    ? opts.findOrca(env)
    : resolveOrcaCli(env, platform, {
        windowsFromWsl,
        ...(mount ? { wslMount: mount } : {}),
        ...(opts.winExec ? { winExec: opts.winExec } : {}),
      }))
  if (!bin) {
    return {
      status: 'failed',
      command: updateCmd,
      message: `Orca CLI was not found; run \`${updateCmd}\` once Orca is installed`,
    }
  }
  const run =
    opts.exec ??
    ((file: string, args: readonly string[], runEnv: Env) =>
      runOrcaPluginUpdate(file, args, runEnv, { windowsFromWsl }))
  const args = fp
    ? ['plugin', 'update', ORCA_PLUGIN_KEY, '--approve', fp, '--json']
    : ['plugin', 'update', ORCA_PLUGIN_KEY, '--json']
  const r = await run(bin, args, env).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
  }))
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const errStr = r.stderr ?? ''
  const parsed = parseJsonObject(out) ?? parseJsonObject(errStr)
  if (r.code === 0 && parsed?.ok === true) {
    const res = parsed.result as { version?: unknown; status?: unknown; updated?: unknown } | undefined
    const after = await readInstalledOrcaPlugin(home, env, platform, opts)
    const version =
      (typeof res?.version === 'string' && res.version ? res.version : undefined) ??
      after.version ??
      undefined
    if (
      opts.targetVersion &&
      isOrcaPluginOutdated({ installed: true, version: version ?? null }, opts.targetVersion)
    ) {
      return {
        status: 'failed',
        command: updateCmd,
        message: `Orca sideby-sessions plugin is still at ${version ?? 'an unknown version'} (expected ${opts.targetVersion})`,
      }
    }
    const unchanged =
      res?.status === 'up-to-date' ||
      res?.updated === false ||
      Boolean(installed.contentHash && after.contentHash === installed.contentHash)
    return {
      status: unchanged ? 'up-to-date' : 'updated',
      ...(version ? { version } : {}),
      command: updateCmd,
      message: unchanged
        ? version
          ? `Orca sideby-sessions plugin is already at ${version}`
          : 'Orca sideby-sessions plugin is already up to date'
        : version
          ? `updated the Orca sideby-sessions plugin to ${version}`
          : 'updated the Orca sideby-sessions plugin',
    }
  }
  const errObj = parsed?.error as
    | { code?: unknown; message?: unknown; data?: Record<string, unknown> }
    | undefined
  const errCode = typeof errObj?.code === 'string' ? errObj.code : ''
  if (r.code === 3 || errCode === 'approval_required' || errCode === 'approval_stale') {
    const approval = parseApprovalData(errObj?.data)
    const expectedModsDir = opts.packageDir
      ? await normalizedPath(join(opts.packageDir, 'mods', 'orca'))
      : undefined
    const targetErr = await validateApprovalTarget(
      errObj?.data,
      approval,
      expectedModsDir,
      windowsFromWsl,
      platform,
      env,
      opts,
    )
    if (targetErr) {
      return {
        status: 'failed',
        command: updateCmd,
        message: targetErr,
      }
    }
    const approveCommand = approval.approvalFingerprint
      ? `${updateCmd} --approve ${approval.approvalFingerprint}`
      : updateCmd
    return {
      status: 'approval-required',
      ...(approval.version ? { version: approval.version } : {}),
      command: updateCmd,
      approveCommand,
      approval,
      ...(approval.details ? { details: approval.details } : {}),
      message:
        errCode === 'approval_stale'
          ? 'Orca permissions changed while reviewing; review the updated permissions and approve again'
          : approval.details
            ? `Orca asks you to approve updated permissions (${approval.details})`
            : 'Orca asks you to approve updated permissions before updating',
    }
  }
  const detail = firstErrorDetail(errObj, r.code, out, errStr)
  return {
    status: 'failed',
    command: updateCmd,
    message: `could not update the Orca sideby-sessions plugin (${detail})`,
  }
}

/** WHY: removes `local.sideby-sessions` from Orca via `orca plugin uninstall` after explicit user confirmation (ADR-0119). */
export async function uninstallOrcaPlugin(
  home: string,
  env: Env,
  opts: OrcaPluginExecOptions = {},
): Promise<OrcaPluginActionResult> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform, opts)
  if (!installed.installed) {
    return { status: 'not-installed', message: 'Orca sideby-sessions plugin is not installed' }
  }
  const windowsFromWsl = installed.host === 'windows-wsl'
  const cliName = cliNameFor(platform, installed.host)
  const uninstallCmd = `${cliName} plugin uninstall ${ORCA_PLUGIN_KEY}`
  const mount = resolveWslMount(home, env, platform, opts)
  const bin = await (opts.findOrca
    ? opts.findOrca(env)
    : resolveOrcaCli(env, platform, {
        windowsFromWsl,
        ...(mount ? { wslMount: mount } : {}),
        ...(opts.winExec ? { winExec: opts.winExec } : {}),
      }))
  if (!bin) {
    return {
      status: 'failed',
      command: uninstallCmd,
      message: `Orca CLI was not found; run \`${uninstallCmd}\` yourself`,
    }
  }
  const run =
    opts.exec ??
    ((file: string, args: readonly string[], runEnv: Env) =>
      runOrcaPluginUpdate(file, args, runEnv, { windowsFromWsl }))
  const r = await run(bin, ['plugin', 'uninstall', ORCA_PLUGIN_KEY, '--json'], env).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
  }))
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const errStr = r.stderr ?? ''
  const parsed = parseJsonObject(out) ?? parseJsonObject(errStr)
  if (r.code === 0 && parsed?.ok === true) {
    return {
      status: 'uninstalled',
      command: uninstallCmd,
      message: 'removed the Orca sideby-sessions plugin',
    }
  }
  const errObj = parsed?.error as { code?: unknown; message?: unknown } | undefined
  const detail = firstErrorDetail(errObj, r.code, out, errStr)
  return {
    status: 'failed',
    command: uninstallCmd,
    message: `could not remove the Orca sideby-sessions plugin (${detail})`,
  }
}

/** WHY: shows the installed `sideby Sessions` panel in Orca's right sidebar without stealing window focus (ADR-0119). */
export async function openOrcaPlugin(
  home: string,
  env: Env,
  opts: OrcaPluginExecOptions = {},
): Promise<OrcaPluginOpenResult> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform, opts)
  if (!installed.installed) {
    return { opened: false, message: 'Orca sideby-sessions plugin is not installed' }
  }
  const windowsFromWsl = installed.host === 'windows-wsl'
  const mount = resolveWslMount(home, env, platform, opts)
  const bin = await (opts.findOrca
    ? opts.findOrca(env)
    : resolveOrcaCli(env, platform, {
        windowsFromWsl,
        ...(mount ? { wslMount: mount } : {}),
        ...(opts.winExec ? { winExec: opts.winExec } : {}),
      }))
  if (!bin) return { opened: false, message: 'Orca CLI was not found' }
  const run =
    opts.exec ??
    ((file: string, args: readonly string[], runEnv: Env) =>
      runOrcaPluginUpdate(file, args, runEnv, { windowsFromWsl }))
  const r = await run(bin, ['plugin', 'open', ORCA_PLUGIN_KEY, '--json'], env).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
  }))
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const errStr = r.stderr ?? ''
  const parsed = parseJsonObject(out) ?? parseJsonObject(errStr)
  if (r.code === 0 && parsed?.ok === true) return { opened: true }
  const errObj = parsed?.error as { code?: unknown; message?: unknown } | undefined
  return { opened: false, message: firstErrorDetail(errObj, r.code, out, errStr) }
}
