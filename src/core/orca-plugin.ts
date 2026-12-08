// Keeps an installed Orca `local.sideby-sessions` plugin in sync with sideby updates (ADR-0119).
// Detects installation by reading Orca's local plugin metadata (zero subprocesses when not installed), checks
// whether the installed source matches this sideby package, refreshes via `orca plugin update local.sideby-sessions
// --json`, and never passes `--approve` automatically.
import { spawn } from 'node:child_process'
import { access, constants, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { ORCA_APP_CLI } from '../panel/orca.ts'
import type { Env } from '../types.ts'
import { which } from './launch.ts'
import { compareVersions } from './version.ts'

export const ORCA_PLUGIN_KEY = 'local.sideby-sessions'
export const ORCA_PLUGIN_UPDATE_COMMAND = `orca plugin update ${ORCA_PLUGIN_KEY}`
const HASH_RE = /^[a-f0-9]{16,128}$/i
const APPROVE_FP_RE = /^ap1-[a-f0-9]{16,128}$/i
const ORCA_UPDATE_TIMEOUT_MS = 15_000
const KILL_GRACE_MS = 1_000

export interface InstalledOrcaPlugin {
  installed: boolean
  version?: string | null
  contentHash?: string
  sourceKind?: string
  sourcePath?: string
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

export interface OrcaPluginRefreshResult {
  status: 'not-installed' | 'updated' | 'up-to-date' | 'source-moved' | 'approval-required' | 'failed'
  version?: string
  message?: string
  command?: string
  details?: string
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

/** Reads the installed `local.sideby-sessions` plugin metadata directly from disk without spawning Orca (ADR-0119). */
export async function readInstalledOrcaPlugin(
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
): Promise<InstalledOrcaPlugin> {
  const pluginsDir = orcaPluginsDir(home, env, platform)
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
      // unreadable manifest still means the plugin is installed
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
      // lockfile metadata is optional
    }
  }
  return {
    installed: true,
    version,
    contentHash,
    ...(sourceKind ? { sourceKind } : {}),
    ...(sourcePath ? { sourcePath } : {}),
  }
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

/** Checks whether a local-path install points at a different resolved `mods/orca` folder than `packageDir` (ADR-0119). */
export async function orcaPluginSourceMismatch(
  installed: InstalledOrcaPlugin,
  packageDir: string | undefined,
): Promise<{ expected: string; recorded: string } | null> {
  if (!installed.installed || !packageDir) return null
  if (installed.sourceKind && installed.sourceKind !== 'local-path') return null
  if (!installed.sourcePath) return null
  const [recorded, expected] = await Promise.all([
    normalizedPath(installed.sourcePath),
    normalizedPath(join(packageDir, 'mods', 'orca')),
  ])
  return recorded === expected ? null : { expected, recorded }
}

/** Builds the Orca plugin portion of an Update plan; null when the plugin is not installed (ADR-0119). */
export async function orcaPluginUpdatePlan(
  home: string,
  target: string,
  env: Env,
  opts: { platform?: NodeJS.Platform; packageDir?: string } = {},
): Promise<OrcaPluginUpdatePlan | null> {
  const installed = await readInstalledOrcaPlugin(home, env, opts.platform)
  if (!installed.installed) return null
  const mismatch = await orcaPluginSourceMismatch(installed, opts.packageDir)
  const outdated = isOrcaPluginOutdated(installed, target)
  if (mismatch) {
    const installCmd = `orca plugin install ${JSON.stringify(mismatch.expected)}`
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
    command: ORCA_PLUGIN_UPDATE_COMMAND,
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

/** Parses `orca plugin update local.sideby-sessions --json` output into a structured refresh result (ADR-0119). */
export function parseOrcaPluginUpdateOutput(
  code: number,
  stdout: string,
  stderr = '',
): OrcaPluginRefreshResult {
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
    const command = fp ? `${ORCA_PLUGIN_UPDATE_COMMAND} --approve ${fp}` : ORCA_PLUGIN_UPDATE_COMMAND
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
    message: `could not update the Orca sideby-sessions plugin (${detail}); run \`${ORCA_PLUGIN_UPDATE_COMMAND}\` yourself`,
  }
}

/** Resolves the Orca desktop CLI, preferring `orca-ide` on Linux so GNOME's `orca` screen reader is never invoked (ADR-0119). */
export async function resolveOrcaCli(
  env: Env,
  platform: NodeJS.Platform = process.platform,
): Promise<string | null> {
  if (platform === 'linux') return which('orca-ide', env)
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
  return platform === 'win32' ? which('orca-ide', env) : null
}

/** Runs Orca with a bounded SIGTERM -> SIGKILL timeout so stubborn subprocesses exit before releasing locks (ADR-0119). */
export function runOrcaPluginUpdate(
  bin: string,
  args: readonly string[],
  env: Env,
  opts: { timeoutMs?: number; graceMs?: number } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const timeoutMs = opts.timeoutMs ?? ORCA_UPDATE_TIMEOUT_MS
  const graceMs = opts.graceMs ?? KILL_GRACE_MS
  return new Promise((resolve) => {
    let settled = false
    let timedOut = false
    let stdout = ''
    let stderr = ''
    const child = spawn(bin, [...args], {
      env: env as NodeJS.ProcessEnv,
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
  } = {},
): Promise<OrcaPluginRefreshResult> {
  const platform = opts.platform ?? process.platform
  const installed = await readInstalledOrcaPlugin(home, env, platform)
  if (!installed.installed) return { status: 'not-installed' }
  const mismatch = await orcaPluginSourceMismatch(installed, opts.packageDir)
  if (mismatch) {
    const command = `orca plugin install ${JSON.stringify(mismatch.expected)}`
    const details = `source moved: ${mismatch.recorded} -> ${mismatch.expected}`
    return {
      status: 'source-moved',
      command,
      details,
      message: `Orca sideby-sessions plugin still points to ${mismatch.recorded} instead of ${mismatch.expected}; review permissions and run: ${command}`,
    }
  }
  const bin = await (opts.findOrca ? opts.findOrca(env) : resolveOrcaCli(env, platform))
  if (!bin) {
    return {
      status: 'failed',
      message: `Orca CLI was not found; run \`${ORCA_PLUGIN_UPDATE_COMMAND}\` once Orca is installed`,
    }
  }
  const run = opts.exec ?? runOrcaPluginUpdate
  const r = await run(bin, ['plugin', 'update', ORCA_PLUGIN_KEY, '--json'], env).catch((err: unknown) => ({
    code: 1,
    stdout: '',
    stderr: err instanceof Error ? err.message : String(err),
  }))
  const out = r.stdout ?? ('output' in r ? r.output : undefined) ?? ''
  const parsed = parseOrcaPluginUpdateOutput(r.code, out, r.stderr ?? '')
  if (parsed.status === 'updated' || parsed.status === 'up-to-date') {
    const after = await readInstalledOrcaPlugin(home, env, platform)
    const afterVersion = parsed.version ?? after.version ?? undefined
    if (
      opts.targetVersion &&
      afterVersion &&
      isOrcaPluginOutdated({ installed: true, version: afterVersion }, opts.targetVersion)
    ) {
      return {
        status: 'failed',
        message: `Orca sideby-sessions plugin is still at ${afterVersion} (expected ${opts.targetVersion}); check its installed source with \`orca plugin list\``,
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
