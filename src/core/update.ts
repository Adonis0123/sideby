// Update Check, Update Notice, Install Method, Update and Auto Update (spec §3.23, ADR-0021). The Update Check is one
// of the two network requests sideby makes on its own (the other is Network Guard, ADR-0053): one GET for the
// `latest` dist-tag, carrying nothing about the user.
// Everything it learns goes to one state file shared by the CLI and every Panel.
import { spawn } from 'node:child_process'
import { access, constants, mkdir, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Env } from '../types.ts'
import { afterInstall, runSkillUpdate } from './after-install.ts'
import { fetchTrace, inCi, proxyFor } from './egress.ts'
import { writeFileAtomic } from './fs-safe.ts'
import { which } from './launch.ts'
import { processAlive, takeFileLock } from './lock.ts'
import {
  type OrcaPluginRefreshResult,
  type OrcaPluginUpdatePlan,
  orcaPluginUpdatePlan,
  refreshOrcaPlugin,
} from './orca-plugin.ts'
import type { Paths } from './paths.ts'
import {
  installedSkills,
  REPO_URL,
  SKILL_UPDATE,
  SKILL_UPDATE_SHOWN,
  skillIsBehind,
  skillOwnerRepo,
} from './skill-check.ts'
import { compareVersions, localBuild, packageVersion, parseLocalBuild, parseVersion } from './version.ts'

export { compareVersions } from './version.ts'

export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
export const NOTICE_INTERVAL_MS = 24 * 60 * 60 * 1000
/** After a failed check (offline, a mirror without the endpoint) the next one waits this long. */
export const RETRY_INTERVAL_MS = 60 * 60 * 1000
/** A failed Auto Update of one version is tried again after this long (a mirror may not have it yet). */
export const AUTO_RETRY_MS = 24 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 5000
export const RELEASE_NOTES = (v: string) => `${REPO_URL}/releases/tag/v${v}`

/** What `update.json` in the state directory holds. Every field is optional; a broken file reads as `{}`. */
export interface UpdateCache {
  /** When the registry last answered. */
  checkedAt?: string
  /** When a check was last tried, answered or not. */
  triedAt?: string
  /** The `latest` dist-tag it answered. */
  latest?: string
  /** When a background check last looked at Auto Update (installed, or waited for a running session). */
  autoTriedAt?: string
  /** The last Update Notice the CLI printed. */
  notified?: { version: string; at: string }
  /** The last Auto Update; `shown` once the CLI has said so. */
  auto?: { from: string; to: string; at: string; ok: boolean; message: string; shown?: boolean }
  /** The last line the CLI printed about a sideby skill behind this version (`version` is the CLI's). */
  skillNotified?: { version: string; at: string }
  /** The last time Auto Update brought the skill to `to` alone; `shown` once the CLI has said so. */
  skillAuto?: { to: string; at: string; ok: boolean; message: string; shown?: boolean }
  /** WHY: persists Orca plugin approval/failure notices across Auto Update and Panel reloads (ADR-0119). */
  orcaPlugin?: {
    at: string
    ok: boolean
    status: string
    message: string
    to?: string
    command?: string
    details?: string
    shown?: boolean
  }
  /** WHY: last time Auto Update caught up an outdated Orca plugin on its own; shown once (ADR-0119). */
  orcaPluginAuto?: { to: string; at: string; ok: boolean; message: string; shown?: boolean }
  /** WHY: last daily notice printed when Auto Update is off and the Orca plugin is behind `current` (ADR-0119). */
  orcaPluginNotified?: { version: string; at: string }
}

/**
 * Why sideby cannot do something itself, for a Panel to say in the viewer's language; `reason` keeps the English
 * text the CLI prints. `reasonAt` carries the path a code needs.
 */
export type ReasonCode =
  'local-build' | 'npx' | 'volta' | 'not-writable' | 'project' | 'source' | 'skill-in-git'

export type InstallKind = 'npm' | 'pnpm' | 'bun' | 'volta' | 'npx' | 'project' | 'source' | 'local'

export interface InstallMethod {
  kind: InstallKind
  /** The installed package folder (real path). */
  packageDir: string
  /** True when sideby can run the Update itself (npm, pnpm or bun global, and npm's folders are writable). */
  canUpdate: boolean
  /** Why it cannot, in a phrase that follows "sideby cannot update itself: ". */
  reason?: string
  reasonCode?: ReasonCode
  /** The folders that are not writable (`not-writable`). */
  reasonAt?: string
  /** npm only: the prefix whose `lib/node_modules` holds sideby. */
  prefix?: string
}

/**
 * Whether the login item starts the new version after `sideby autostart --refresh --json`: it was rewritten, or it
 * already named this sideby (an npm update keeps the path). It exits 0 also when the rewrite was refused.
 */
export function autostartRefreshed(code: number | null, stdout: string): boolean {
  if (code !== 0) return false
  try {
    const r = JSON.parse(stdout) as { changed?: unknown; state?: unknown; current?: unknown } | null
    return r?.changed === true || (r?.state === 'on' && r.current === true)
  } catch {
    return false
  }
}

/** Swapped in tests through `bindUpdateDeps`; the real machine otherwise. */
export interface UpdateDeps {
  fetch: typeof fetch
  now: () => Date
  /** Real path of the running sideby package. */
  packageDir: () => Promise<string>
  writable: (dir: string) => Promise<boolean>
  alive: (pid: number) => boolean
  /** Runs a program, streaming its output to `onOutput`; resolves with the exit code and the whole output. */
  exec: (
    file: string,
    args: readonly string[],
    opts: { env: Env; onOutput?: (text: string) => void },
  ) => Promise<{ code: number; output: string }>
  /** Starts `sideby ui --background --no-open --port <port>` from the newly installed code, detached; false when it could not start. */
  restartPanel: (env: Env, port: number) => Promise<boolean>
  /** Starts a program detached, nothing kept of its output; false when it could not start. */
  startDetached: (file: string, args: readonly string[], env: Env) => Promise<boolean>
  /** Whether `sideby app install` put a desktop app in this home (its files carry the app marker). */
  appInstalled: (home: string, env: Env) => Promise<boolean>
  /** Runs `sideby app install --json` from the newly installed code and waits; false when it failed. */
  refreshApp: (env: Env) => Promise<boolean>
  /**
   * Whether `sideby autostart on` (or `sideby menubar on`, ADR-0034) put its login item in this home (its file carries
   * the sideby marker).
   */
  autostartInstalled: (home: string, command?: LoginItemCommand) => Promise<boolean>
  /** Runs `sideby <command> --refresh --json` from the newly installed code and waits; false when it failed. */
  refreshAutostart: (env: Env, command?: LoginItemCommand) => Promise<boolean>
  /** WHY: zero-subprocess check for an existing sideby-owned Orca agy shim (ADR-0096). */
  orcaShimInstalled?: (home: string, env: Env) => Promise<boolean>
  /** WHY: refreshes an installed Orca agy shim from the newly installed `sideby` binary (ADR-0096). */
  refreshOrcaShim?: (env: Env) => Promise<boolean>
  /** WHY: refreshes an installed Orca `local.sideby-sessions` plugin after an update or switch (ADR-0119). */
  refreshOrcaPlugin?: (
    home: string,
    env: Env,
    opts?: { packageDir?: string; targetVersion?: string },
  ) => Promise<OrcaPluginRefreshResult>
}

/** The commands whose login item records the sideby it starts. */
export type LoginItemCommand = 'autostart' | 'menubar'

/** The folder of the sideby package this module belongs to: two levels above src/, three above dist/src/. */
export async function ownPackageDir(): Promise<string> {
  const here = dirname(fileURLToPath(import.meta.url))
  for (const up of ['../..', '../../..']) {
    const dir = join(here, up)
    try {
      const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { name?: string }
      if (pkg.name === 'sideby') return await realpath(dir)
    } catch {
      // try the next layout
    }
  }
  return realpath(join(here, '../..'))
}

/**
 * Node's `fetch` ignores `HTTPS_PROXY` and the like, so on a network that only reaches npm through a proxy the check
 * would time out. An `https://` registry the proxy variables cover is asked through that proxy, as npm itself would.
 */
async function registryFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.startsWith('https://') || !proxyFor(url, process.env)) return fetch(input, init)
  try {
    const body = await fetchTrace(url, process.env, FETCH_TIMEOUT_MS, 'sideby-update-check')
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
  } catch (err) {
    const e = err as NodeJS.ErrnoException
    const status = /^HTTP (\d{3})$/.exec(e.message ?? '')
    if (status) return new Response(null, { status: Number(status[1]) })
    // Plain words that never carry the proxy address or its password.
    const why =
      e.message === 'timeout'
        ? Object.assign(new Error('timed out'), { name: 'TimeoutError' })
        : e.code === 'ECONNREFUSED'
          ? new Error('the proxy in HTTPS_PROXY refused the connection; is it running?')
          : e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN'
            ? new Error('the address could not be looked up; offline?')
            : new Error(
                e.message?.startsWith('the proxy') || e.message?.startsWith('a ')
                  ? `${e.message} (HTTPS_PROXY)`
                  : 'the request through the proxy in HTTPS_PROXY failed',
              )
    throw why
  }
}

const realDeps: UpdateDeps = {
  fetch: registryFetch,
  now: () => new Date(),
  packageDir: ownPackageDir,
  writable: (dir) =>
    access(dir, constants.W_OK).then(
      () => true,
      () => false,
    ),
  alive: processAlive,
  exec: (file, args, opts) =>
    new Promise((resolve) => {
      let output = ''
      const child = spawn(file, args, {
        env: opts.env as NodeJS.ProcessEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      const take = (b: Buffer) => {
        const text = b.toString('utf8')
        output += text
        opts.onOutput?.(text)
      }
      child.stdout.on('data', take)
      child.stderr.on('data', take)
      child.once('error', (err) => resolve({ code: 127, output: `${output}${err.message}\n` }))
      child.once('close', (code) => resolve({ code: code ?? 1, output }))
    }),
  restartPanel: (env, port) =>
    new Promise((resolve) => {
      // By name, so the new code runs even where the install moved (pnpm keeps each version in its own folder). The
      // new process replaces the old Panel itself: it stops a background Panel of another build before it starts.
      const child = spawn('sideby', ['ui', '--background', '--no-open', '--port', String(port)], {
        env: env as NodeJS.ProcessEnv,
        detached: true,
        stdio: 'ignore',
      })
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
      child.once('error', () => resolve(false))
    }),
  startDetached: (file, args, env) =>
    new Promise((resolve) => {
      const child = spawn(file, args, { env: env as NodeJS.ProcessEnv, detached: true, stdio: 'ignore' })
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
      child.once('error', () => resolve(false))
    }),
  appInstalled: async (home, env) => {
    const { appInstalled } = await import('../desktop/app.ts')
    return appInstalled({ home, env, platform: process.platform })
  },
  refreshApp: (env) =>
    new Promise((resolve) => {
      // By name, like restartPanel: the new code records its own Node and entry and draws the current mark.
      const child = spawn('sideby', ['app', 'install', '--json'], {
        env: env as NodeJS.ProcessEnv,
        stdio: 'ignore',
        timeout: 120_000,
      })
      child.once('error', () => resolve(false))
      child.once('close', (code) => resolve(code === 0))
    }),
  autostartInstalled: async (home, command = 'autostart') => {
    const { autostartInstalled } = await import('./autostart.ts')
    if (command === 'autostart') return autostartInstalled(home)
    const { MENUBAR_AGENT } = await import('../menubar/agent.ts')
    return autostartInstalled(home, MENUBAR_AGENT)
  },
  refreshAutostart: (env, command = 'autostart') =>
    new Promise((resolve) => {
      // By name, like refreshApp: the new code records its own Node and entry; it never creates a login item.
      const child = spawn('sideby', [command, '--refresh', '--json'], {
        env: env as NodeJS.ProcessEnv,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 60_000,
      })
      let out = ''
      child.stdout?.on('data', (d) => {
        if (out.length < 65_536) out += d.toString()
      })
      child.once('error', () => resolve(false))
      child.once('close', (code) => resolve(autostartRefreshed(code, out)))
    }),
  orcaShimInstalled: async (home, env) => {
    const { orcaShimInstalled } = await import('./orca-shim.ts')
    return orcaShimInstalled(home, env)
  },
  refreshOrcaShim: (env) =>
    new Promise((resolve) => {
      // WHY: run from the newly installed `sideby` by name so its latest shim template and global bin path are written.
      const child = spawn('sideby', ['orca', 'setup', '--refresh', '--json'], {
        env: env as NodeJS.ProcessEnv,
        stdio: 'ignore',
        timeout: 30_000,
      })
      child.once('error', () => resolve(false))
      child.once('close', (code) => resolve(code === 0))
    }),
  refreshOrcaPlugin: (home, env, opts) => refreshOrcaPlugin(home, env, opts),
}

let override: Partial<UpdateDeps> = {}
/** Internal, for tests: replaces parts of the machine. Not part of the plugin or Portal contract. */
export function bindUpdateDeps(deps: Partial<UpdateDeps>): () => void {
  const before = override
  override = { ...override, ...deps }
  return () => {
    override = before
  }
}
const deps = (): UpdateDeps => ({ ...realDeps, ...override })

/** Runs a program through the swappable machine (tests bind `exec`); a Local Build switch installs with it. */
export const runProgram: UpdateDeps['exec'] = (file, args, opts) => deps().exec(file, args, opts)
/** The machine in use: the real one, or the parts tests bound. Internal, for after-install.ts and local-build.ts. */
export const updateMachine = (): UpdateDeps => deps()
/** The lock every install shares (`update-install.lock`), so a Local Build switch never races an Update. */
export const takeInstallLock = (paths: Paths) => takeLock(paths, 'update-install.lock').catch(() => null)

export const isNewer = (latest: string | undefined, current: string): latest is string =>
  latest !== undefined && compareVersions(latest, current) === 1

/**
 * The jump keeps the major version (0.11 → 0.12, 1.2 → 1.9). Auto Update only takes these; 0.x → 1.0 or 1.x → 2.0
 * only gets a notice.
 */
export function sameLine(from: string, to: string): boolean {
  const a = parseVersion(from)?.core
  const b = parseVersion(to)?.core
  return Boolean(a && b && a[0] === b[0])
}

const set = (v: string | undefined) => v !== undefined && v !== '' && v !== '0' && v.toLowerCase() !== 'false'

// `inCi` lives in core/egress.ts, a leaf module `network-hook` may import.
export { inCi }

type UpdateSettings = { update?: { check?: boolean; auto?: boolean } }

export type ChecksOffCode = 'local-build' | 'env' | 'config' | 'ci'

/** Why Update Checks are off, with a code for the Panel, or null when they are on (spec §3.23). */
export function checksOffWhy(
  env: Env,
  config: UpdateSettings,
  local = localBuild() !== null,
): { code: ChecksOffCode; text: string } | null {
  // A Local Build (ADR-0024) follows the checkout: a notice or an Auto Update would only replace it with npm's.
  if (local) return { code: 'local-build', text: 'this is a local build (pnpm local)' }
  if (set(env.SIDEBY_NO_UPDATE_NOTIFIER)) return { code: 'env', text: 'SIDEBY_NO_UPDATE_NOTIFIER is set' }
  if (set(env.NO_UPDATE_NOTIFIER)) return { code: 'env', text: 'NO_UPDATE_NOTIFIER is set' }
  if (config.update?.check === false) return { code: 'config', text: 'config update.check is false' }
  if (inCi(env)) return { code: 'ci', text: 'running in CI' }
  return null
}

/** Why Update Checks are off, or null when they are on (spec §3.23). */
export function checksOff(env: Env, config: UpdateSettings, local = localBuild() !== null): string | null {
  return checksOffWhy(env, config, local)?.text ?? null
}

/** The registry checks and installs use: `SIDEBY_UPDATE_REGISTRY` (http or https only), else npm's. */
function registryOf(env: Env): string {
  const base = (env.SIDEBY_UPDATE_REGISTRY || DEFAULT_REGISTRY).replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base))
    throw new Error(
      'SIDEBY_UPDATE_REGISTRY must be an http or https URL, such as https://registry.npmmirror.com',
    )
  return base
}

/** The registry as messages show it: without a user name or password a mirror URL may carry. */
function shownRegistry(base: string): string {
  try {
    const u = new URL(base)
    u.username = ''
    u.password = ''
    return u.href.replace(/\/+$/, '')
  } catch {
    return 'the registry in SIDEBY_UPDATE_REGISTRY'
  }
}

const cacheFile = (p: Paths) => join(p.stateDir, 'update.json')
const str = (v: unknown): v is string => typeof v === 'string'

export async function readUpdateCache(paths: Paths): Promise<UpdateCache> {
  try {
    const data = JSON.parse(await readFile(cacheFile(paths), 'utf8')) as unknown
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return {}
    const d = data as Record<string, unknown>
    const out: UpdateCache = {}
    if (str(d.checkedAt)) out.checkedAt = d.checkedAt
    if (str(d.triedAt)) out.triedAt = d.triedAt
    if (str(d.autoTriedAt)) out.autoTriedAt = d.autoTriedAt
    if (str(d.latest) && parseVersion(d.latest)) out.latest = d.latest
    const n = d.notified as Record<string, unknown> | undefined
    if (n && str(n.version) && str(n.at)) out.notified = { version: n.version, at: n.at }
    const a = d.auto as Record<string, unknown> | undefined
    if (a && str(a.from) && str(a.to) && str(a.at) && typeof a.ok === 'boolean' && str(a.message))
      out.auto = {
        from: a.from,
        to: a.to,
        at: a.at,
        ok: a.ok,
        message: a.message,
        ...(a.shown ? { shown: true } : {}),
      }
    const sn = d.skillNotified as Record<string, unknown> | undefined
    if (sn && str(sn.version) && str(sn.at)) out.skillNotified = { version: sn.version, at: sn.at }
    const sa = d.skillAuto as Record<string, unknown> | undefined
    if (sa && str(sa.to) && str(sa.at) && typeof sa.ok === 'boolean' && str(sa.message))
      out.skillAuto = {
        to: sa.to,
        at: sa.at,
        ok: sa.ok,
        message: sa.message,
        ...(sa.shown ? { shown: true } : {}),
      }
    const op = d.orcaPlugin as Record<string, unknown> | undefined
    if (op && str(op.at) && typeof op.ok === 'boolean' && str(op.status) && str(op.message))
      out.orcaPlugin = {
        at: op.at,
        ok: op.ok,
        status: op.status,
        message: op.message,
        ...(str(op.to) ? { to: op.to } : {}),
        ...(str(op.command) ? { command: op.command } : {}),
        ...(str(op.details) ? { details: op.details } : {}),
        ...(op.shown ? { shown: true } : {}),
      }
    const opa = d.orcaPluginAuto as Record<string, unknown> | undefined
    if (opa && str(opa.to) && str(opa.at) && typeof opa.ok === 'boolean' && str(opa.message))
      out.orcaPluginAuto = {
        to: opa.to,
        at: opa.at,
        ok: opa.ok,
        message: opa.message,
        ...(opa.shown ? { shown: true } : {}),
      }
    const opn = d.orcaPluginNotified as Record<string, unknown> | undefined
    if (opn && str(opn.version) && str(opn.at)) out.orcaPluginNotified = { version: opn.version, at: opn.at }
    return out
  } catch {
    return {}
  }
}

/**
 * Merges a change into the cache file. The file is read again first, and `change` may be a function of what is there
 * now, so a writer that decides from an older read (the CLI marking an Auto Update shown) never overwrites a newer
 * field another process wrote meanwhile.
 */
export async function updateUpdateCache(
  paths: Paths,
  change: Partial<UpdateCache> | ((now: UpdateCache) => Partial<UpdateCache>),
): Promise<UpdateCache> {
  const cur = await readUpdateCache(paths)
  const next = { ...cur, ...(typeof change === 'function' ? change(cur) : change) }
  await mkdir(paths.stateDir, { recursive: true, mode: 0o700 })
  await writeFileAtomic(cacheFile(paths), `${JSON.stringify(next, null, 2)}\n`, 0o600)
  return next
}

const age = (iso: string | undefined, now: Date) => (iso ? now.getTime() - Date.parse(iso) : Number.NaN)

/** A check is due: no answer within a day, and no attempt within the hour (so being offline costs one try an hour). */
export function checkDue(cache: UpdateCache, now: Date): boolean {
  return !(age(cache.checkedAt, now) < CHECK_INTERVAL_MS) && !(age(cache.triedAt, now) < RETRY_INTERVAL_MS)
}

/**
 * Auto Update is on and the cache names a newer version it has not installed: never tried, or a failed try a day
 * ago. Lets the CLI start a background check even when a Panel already ran today's check.
 */
export function autoPending(cache: UpdateCache, current: string, config: UpdateSettings, now: Date): boolean {
  if (config.update?.auto !== true || !isNewer(cache.latest, current)) return false
  // Waiting for a running session: look again within the hour, not after every command.
  if (age(cache.autoTriedAt, now) < RETRY_INTERVAL_MS) return false
  const a = cache.auto
  if (!a || a.to !== cache.latest) return true
  return !a.ok && !(age(a.at, now) < AUTO_RETRY_MS)
}

/** Asks the registry for the `latest` dist-tag. Throws with a message that names the registry and what to do. */
export async function fetchLatest(env: Env): Promise<string> {
  const base = registryOf(env)
  const shown = shownRegistry(base)
  let res: Response
  try {
    res = await deps().fetch(`${base}/-/package/sideby/dist-tags`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch (err) {
    const why = (err as Error).name === 'TimeoutError' ? 'timed out' : (err as Error).message
    throw new Error(
      `could not reach ${shown} (${why}); check the connection (and HTTPS_PROXY if you use a proxy), or set SIDEBY_UPDATE_REGISTRY to a mirror`,
    )
  }
  if (!res.ok)
    throw new Error(
      `${shown} answered ${res.status} for sideby's versions; try again later, or set SIDEBY_UPDATE_REGISTRY`,
    )
  const body = (await res.json().catch(() => null)) as { latest?: unknown } | null
  const latest = body?.latest
  if (typeof latest !== 'string' || !parseVersion(latest))
    throw new Error(
      `${shown} did not name a latest sideby version; set SIDEBY_UPDATE_REGISTRY to the npm registry`,
    )
  return latest
}

/** Runs one Update Check and records it, answered or not. Never throws. */
export async function refreshUpdateCheck(paths: Paths, env: Env): Promise<UpdateCache> {
  const at = deps().now().toISOString()
  try {
    const latest = await fetchLatest(env)
    return await updateUpdateCache(paths, { checkedAt: at, triedAt: at, latest })
  } catch {
    return updateUpdateCache(paths, { triedAt: at }).catch(() => readUpdateCache(paths))
  }
}

/** A lock older than this has outlived any install; its pid may since belong to another process. */
const LOCK_MAX_MS = 60 * 60 * 1000
/** A lock file another process has just created and not yet written to. */
const LOCK_WRITE_GRACE_MS = 60 * 1000
/** How often a holder touches its lock; one nobody touched for `LOCK_STALE_MS` is free. */
const LOCK_BEAT_MS = 15 * 1000
const LOCK_STALE_MS = 2 * 60 * 1000

/**
 * An exclusive lock file in the state directory holding `<pid> <ms since epoch>`. It is held while that pid runs, the
 * lock is under an hour old and its holder still touches it (every 15 s), however long an install takes on a slow
 * mirror. A lock not touched for two minutes is free even when its pid runs: a Portal's worker thread that was ended
 * mid-install leaves it behind in a process that lives on. An empty or unreadable lock is held for a minute (its owner
 * may still be writing it). Null when held: the second caller fails at once instead of waiting. Release removes the
 * file only while it still names this process.
 */
async function takeLock(paths: Paths, name: string): Promise<(() => Promise<void>) | null> {
  const d = deps()
  await mkdir(paths.stateDir, { recursive: true, mode: 0o700 })
  return takeFileLock(join(paths.stateDir, name), {
    alive: d.alive,
    now: () => d.now().getTime(),
    maxMs: LOCK_MAX_MS,
    staleMs: LOCK_STALE_MS,
    beatMs: LOCK_BEAT_MS,
    writeGraceMs: LOCK_WRITE_GRACE_MS,
  }).catch(() => null)
}

/**
 * The Update Notice line the CLI may print now, or null. Once per new version per day; `current` is the running
 * version.
 */
export function noticeLine(cache: UpdateCache, current: string, now: Date): string | null {
  if (!isNewer(cache.latest, current)) return null
  const n = cache.notified
  if (n && n.version === cache.latest && age(n.at, now) < NOTICE_INTERVAL_MS) return null
  return `sideby ${cache.latest} is available (you have ${current}) · run \`sideby update\``
}

/** What the CLI says once about the last Auto Update, or null. */
export function autoUpdateLine(cache: UpdateCache): string | null {
  const a = cache.auto
  if (!a || a.shown) return null
  return a.ok
    ? `sideby updated itself from ${a.from} to ${a.to} (${RELEASE_NOTES(a.to)})`
    : `sideby could not update itself to ${a.to}: ${a.message}`
}

/** What the CLI says once about the skill Auto Update brought up to date alone, or null. */
export function skillAutoLine(cache: UpdateCache): string | null {
  const a = cache.skillAuto
  if (!a || a.shown) return null
  return a.ok
    ? `sideby updated the sideby skill agents read to ${a.to}`
    : `sideby could not update the sideby skill to ${a.to}: ${a.message}`
}

/** WHY: prints once when background Auto Update caught up an outdated Orca plugin (ADR-0119). */
export function orcaPluginAutoLine(cache: UpdateCache): string | null {
  const a = cache.orcaPluginAuto
  if (!a || a.shown) return null
  return a.ok
    ? `sideby updated the Orca sideby-sessions plugin to ${a.to}`
    : `sideby could not update the Orca sideby-sessions plugin to ${a.to}: ${a.message}`
}

export interface OrcaPluginBehind {
  installed: string | null
  canRun: boolean
  sourceMoved?: boolean
}

export const orcaPluginBehind = (plan: OrcaPluginUpdatePlan | null): OrcaPluginBehind | null =>
  plan && (plan.outdated || plan.sourceMoved)
    ? {
        installed: plan.installed,
        canRun: plan.canRun,
        ...(plan.sourceMoved ? { sourceMoved: true } : {}),
      }
    : null

/** WHY: daily TTY reminder only when the plugin source moved and cannot auto-sync (ADR-0119). */
export function orcaPluginNoticeLine(
  cache: UpdateCache,
  current: string,
  _config: UpdateSettings,
  orca: OrcaPluginBehind | null,
  now: Date,
): string | null {
  if (!orca || orca.canRun) return null
  if (cache.orcaPlugin && !cache.orcaPlugin.ok && !cache.orcaPlugin.shown) return null
  const n = cache.orcaPluginNotified
  if (n && n.version === current && age(n.at, now) < NOTICE_INTERVAL_MS) return null
  if (orca.sourceMoved)
    return `the Orca sideby-sessions plugin points to another folder (installed ${orca.installed ?? 'unknown'}, this sideby is ${current}) · run \`sideby orca plugin install\` to reconnect`
  return `the Orca sideby-sessions plugin is for ${orca.installed ?? 'an older sideby'} (this sideby is ${current}) · run \`sideby orca plugin update\``
}

/**
 * WHY: default-on local catch-up predicate for an installed same-source Orca plugin behind the running CLI (ADR-0119).
 * Uses zero network and never passes `--approve`; waits when CLI Auto Update will upgrade both together, retries
 * transient failures (e.g. Orca closed) after an hour, and waits a day for the same version on `approval-required`.
 */
export function orcaPluginAutoPending(
  cache: UpdateCache,
  current: string,
  config: UpdateSettings,
  orca: OrcaPluginBehind | null,
  now: Date,
): boolean {
  if (!orca?.canRun) return false
  if (config.update?.auto === true && isNewer(cache.latest, current)) return false
  const op = cache.orcaPlugin
  if (op && !op.ok && (!op.to || op.to === current)) {
    const waitMs =
      op.status === 'approval-required' || op.status === 'source-moved' ? AUTO_RETRY_MS : RETRY_INTERVAL_MS
    if (age(op.at, now) < waitMs) return false
  }
  const a = cache.orcaPluginAuto
  if (a && a.to === current && age(a.at, now) < (a.ok ? RETRY_INTERVAL_MS : AUTO_RETRY_MS)) return false
  return true
}

/**
 * The sideby skill an agent reads, as the CLI sees it after a command: the version of the first one behind
 * `current` (null: one without a version), and whether sideby may update it. Absent when none is behind.
 */
export interface SkillBehind {
  installed: string | null
  canRun: boolean
}

/** The skill part of a `SkillUpdatePlan` toward the running version, as `afterCommandPlan` takes it. */
export const skillBehind = (plan: SkillUpdatePlan | null, current: string): SkillBehind | null =>
  plan?.outdated
    ? { installed: plan.installed.find((v) => skillIsBehind(v, current)) ?? null, canRun: plan.canRun }
    : null

/**
 * The line about a skill behind this version the CLI may print now (spec §3.23), or null: once a day per CLI version,
 * and never while Auto Update is on (the background check brings the skill along) and sideby may update it.
 */
export function skillNoticeLine(
  cache: UpdateCache,
  current: string,
  config: UpdateSettings,
  skill: SkillBehind | null,
  now: Date,
): string | null {
  if (!skill || (config.update?.auto === true && skill.canRun)) return null
  const n = cache.skillNotified
  if (n && n.version === current && age(n.at, now) < NOTICE_INTERVAL_MS) return null
  return `the sideby skill agents read is for ${skill.installed ?? 'an older sideby'} (this sideby is ${current}) · run \`sideby update\``
}

/**
 * Auto Update is on, the CLI is the newest version the cache knows, and the skill is behind it where sideby may
 * update it, not tried for this version yet (or a failed try a day ago). A newer CLI waiting is left to the Update
 * of the CLI: the skills tool fetches the default branch, which would put the skill ahead of this CLI.
 */
export function skillAutoPending(
  cache: UpdateCache,
  current: string,
  config: UpdateSettings,
  skill: SkillBehind | null,
  now: Date,
): boolean {
  if (config.update?.auto !== true || !skill?.canRun || isNewer(cache.latest, current)) return false
  const a = cache.skillAuto
  if (!a || a.to !== current) return true
  return !a.ok && !(age(a.at, now) < AUTO_RETRY_MS)
}

/** The `_notice` of a `--json` output (spec §3.23): what an agent should mention once its task is done. */
export interface JsonNotice {
  update?: { current: string; latest: string; command: string; message: string }
  skill?: { installed: string | null; current: string; command: string; message: string }
}

/**
 * The `_notice` for a `--json` output, from the cached Update Check and the versions of the installed sideby skills
 * (`null` for one written before skills had a version); null when there is nothing to say or checks are off. It
 * reads no network: an agent sees what the last check found, as a person sees the Update Notice.
 */
export function jsonNotice(
  cache: UpdateCache,
  current: string,
  config: UpdateSettings,
  env: Env,
  skills: readonly (string | null)[],
  skillCommand: string,
): JsonNotice | null {
  if (checksOff(env, config)) return null
  const out: JsonNotice = {}
  if (isNewer(cache.latest, current))
    out.update = {
      current,
      latest: cache.latest,
      command: 'sideby update',
      message: `sideby ${cache.latest} is available (this is ${current}); \`sideby update\` shows what it runs and updates after --yes`,
    }
  const stale = skills.find((v) => v !== current)
  if (stale !== undefined)
    out.skill = {
      installed: stale,
      current,
      command: skillCommand,
      message: `the installed sideby skill is ${stale ? `for sideby ${stale}` : 'from before skills had a version'}; this sideby is ${current}. \`${skillCommand}\` updates it`,
    }
  return out.update || out.skill ? out : null
}

/**
 * What the CLI does after a command (spec §3.23), decided from the cache: the lines to print (the Auto Update result,
 * then the Update Notice), the change that records them, and whether to start a background check. The caller prints,
 * writes `record` with `updateUpdateCache` and starts the check; nothing here touches the machine.
 */
export function afterCommandPlan(
  cache: UpdateCache,
  current: string,
  config: UpdateSettings,
  env: Env,
  now: Date,
  skill: SkillBehind | null = null,
  orca: OrcaPluginBehind | null = null,
): { lines: string[]; record: ((cur: UpdateCache) => Partial<UpdateCache>) | null; startCheck: boolean } {
  if (checksOff(env, config)) return { lines: [], record: null, startCheck: false }
  const lines: string[] = []
  const auto = autoUpdateLine(cache)
  const skillAuto = skillAutoLine(cache)
  const orcaAuto = orcaPluginAutoLine(cache)
  const orcaNotice =
    cache.orcaPlugin && !cache.orcaPlugin.ok && !cache.orcaPlugin.shown ? cache.orcaPlugin.message : null
  const notice = noticeLine(cache, current, now)
  // A newer CLI's notice already leads to `sideby update`, which brings the skill along.
  const skillNotice = notice ? null : skillNoticeLine(cache, current, config, skill, now)
  const orcaPluginNotice = notice ? null : orcaPluginNoticeLine(cache, current, config, orca, now)
  for (const l of [auto, skillAuto, orcaAuto, orcaNotice, notice, skillNotice, orcaPluginNotice])
    if (l) lines.push(l)
  const shownAuto = cache.auto
  const shownSkillAuto = cache.skillAuto
  const shownOrcaAuto = cache.orcaPluginAuto
  const shownOrca = cache.orcaPlugin
  const record = lines.length
    ? (cur: UpdateCache): Partial<UpdateCache> => ({
        // Mark only the Auto Update that was printed; a newer one written meanwhile stays to be said.
        ...(auto && cur.auto && cur.auto.at === shownAuto?.at && cur.auto.to === shownAuto.to
          ? { auto: { ...cur.auto, shown: true } }
          : {}),
        ...(skillAuto && cur.skillAuto && cur.skillAuto.at === shownSkillAuto?.at
          ? { skillAuto: { ...cur.skillAuto, shown: true } }
          : {}),
        ...(orcaAuto && cur.orcaPluginAuto && cur.orcaPluginAuto.at === shownOrcaAuto?.at
          ? { orcaPluginAuto: { ...cur.orcaPluginAuto, shown: true } }
          : {}),
        ...(orcaNotice && cur.orcaPlugin && cur.orcaPlugin.at === shownOrca?.at
          ? { orcaPlugin: { ...cur.orcaPlugin, shown: true } }
          : {}),
        ...(notice ? { notified: { version: cache.latest!, at: now.toISOString() } } : {}),
        ...(skillNotice ? { skillNotified: { version: current, at: now.toISOString() } } : {}),
        ...(orcaPluginNotice ? { orcaPluginNotified: { version: current, at: now.toISOString() } } : {}),
      })
    : null
  return {
    lines,
    record,
    startCheck:
      checkDue(cache, now) ||
      autoPending(cache, current, config, now) ||
      skillAutoPending(cache, current, config, skill, now) ||
      orcaPluginAutoPending(cache, current, config, orca, now),
  }
}

/** Where the running copy comes from (spec §3.23 table); reads only paths. */
export async function installMethod(env: Env): Promise<InstallMethod> {
  const d = deps()
  const packageDir = await d.packageDir()
  const p = packageDir.split(sep).join('/')
  const at = (kind: InstallKind, extra: Partial<InstallMethod> = {}): InstallMethod => ({
    kind,
    packageDir,
    canUpdate: false,
    ...extra,
  })
  try {
    if (parseLocalBuild(JSON.parse(await readFile(join(packageDir, 'dist', 'build.json'), 'utf8'))))
      return at('local', {
        reason: 'it is a local build; run `pnpm local --off` in the sideby checkout to go back to npm',
        reasonCode: 'local-build',
      })
  } catch {
    // no build file: not a Local Build
  }
  if (p.includes('/_npx/'))
    return at('npx', {
      reason: 'it runs from the npx cache, which fetches a version per call',
      reasonCode: 'npx',
    })
  // Volta keeps a global package under its own npm prefix; installing there behind its back breaks its records.
  if (p.includes('/.volta/'))
    return at('volta', { reason: 'Volta manages this install', reasonCode: 'volta' })
  const npm = /^(.*)\/lib\/node_modules\/sideby$/.exec(p)
  if (npm) {
    const prefix = npm[1]!
    const blocked: string[] = []
    for (const dir of [dirname(packageDir), join(prefix, 'bin')])
      if (!(await d.writable(dir))) blocked.push(dir)
    return at('npm', {
      prefix,
      canUpdate: !blocked.length,
      ...(blocked.length
        ? {
            reason: `${blocked.join(' and ')} ${blocked.length > 1 ? 'are' : 'is'} not writable by you`,
            reasonCode: 'not-writable' as const,
            reasonAt: blocked.join(', '),
          }
        : {}),
    })
  }
  const pnpmHome = env.PNPM_HOME?.split(sep).join('/')
  if (p.includes('/pnpm/global/') || (pnpmHome && p.startsWith(`${pnpmHome.replace(/\/+$/, '')}/`)))
    return at('pnpm', { canUpdate: true })
  if (p.includes('/.bun/install/global/')) return at('bun', { canUpdate: true })
  if (p.includes('/node_modules/'))
    return at('project', { reason: 'it is a dependency of a project', reasonCode: 'project' })
  return at('source', { reason: 'it runs from a source checkout', reasonCode: 'source' })
}

/**
 * The command an Update runs (or that the user runs) for `version`; `run` is set only when sideby may run it. With
 * `SIDEBY_UPDATE_REGISTRY`, installs use that registry too, so the version the check found is the one fetched.
 */
export function updateCommand(
  method: InstallMethod,
  version: string,
  env: Env = {},
): { text: string; run?: { file: string; args: string[] } } {
  const spec = `sideby@${version}`
  const reg = env.SIDEBY_UPDATE_REGISTRY ? ['--registry', registryOf(env)] : []
  const shownReg = reg.length ? ` --registry ${shownRegistry(registryOf(env))}` : ''
  switch (method.kind) {
    case 'npm':
      return {
        text: `npm install -g ${spec}${shownReg}`,
        ...(method.canUpdate
          ? { run: { file: 'npm', args: ['install', '-g', '--prefix', method.prefix!, ...reg, spec] } }
          : {}),
      }
    case 'pnpm':
      return {
        text: `pnpm add -g ${spec}${shownReg}`,
        run: { file: 'pnpm', args: ['add', '-g', ...reg, spec] },
      }
    case 'bun':
      return {
        text: `bun add -g ${spec}${shownReg}`,
        run: { file: 'bun', args: ['add', '-g', ...reg, spec] },
      }
    case 'volta':
      return { text: `volta install ${spec}` }
    case 'npx':
      return { text: 'npx sideby@latest' }
    case 'project':
      return { text: `npm install ${spec}` }
    case 'source':
      return { text: 'git pull && pnpm install' }
    case 'local':
      return { text: 'pnpm local --off' }
  }
}

const runningDir = (p: Paths) => join(p.stateDir, 'running')

/**
 * Records that this process runs a Host (`run`, `login`, `next`, `resume`) so an Auto Update waits for it; returns the
 * function that removes the record. Failing to write the record never stops a Launch.
 */
export async function markRunning(paths: Paths, pid = process.pid): Promise<() => Promise<void>> {
  const file = join(runningDir(paths), String(pid))
  try {
    await mkdir(runningDir(paths), { recursive: true, mode: 0o700 })
    await writeFileAtomic(file, `${deps().now().toISOString()}\n`, 0o600)
  } catch {
    return async () => {}
  }
  return () => rm(file, { force: true })
}

/** Pids of sideby processes that run a Host now; records of processes that ended are removed. */
export async function runningSessions(paths: Paths): Promise<number[]> {
  let names: string[]
  try {
    names = await readdir(runningDir(paths))
  } catch {
    return []
  }
  const out: number[] = []
  for (const name of names) {
    const pid = Number(name)
    if (!Number.isInteger(pid) || pid <= 0) continue
    if (deps().alive(pid)) out.push(pid)
    else await rm(join(runningDir(paths), name), { force: true })
  }
  return out
}

export interface UpdatePlan {
  current: string
  latest: string
  available: boolean
  method: InstallMethod
  /** The command for the user to see; `canRun` says whether sideby runs it after a confirmation. */
  command: string
  canRun: boolean
  releaseNotes: string
  /** The installed sideby skill, which an Update brings along (absent when none is installed). */
  skill?: SkillUpdatePlan
  /** WHY: installed Orca `local.sideby-sessions` plugin plan included in JSON previews (ADR-0119). */
  orcaPlugin?: OrcaPluginUpdatePlan
}

export function planFrom(method: InstallMethod, current: string, latest: string, env: Env = {}): UpdatePlan {
  const cmd = updateCommand(method, latest, env)
  return {
    current,
    latest,
    available: isNewer(latest, current),
    method,
    command: cmd.text,
    canRun: Boolean(cmd.run),
    releaseNotes: RELEASE_NOTES(latest),
  }
}

/** The Install Method as outputs show it: no folder of this machine. */
export const shownMethod = (m: InstallMethod) => ({
  kind: m.kind,
  canUpdate: m.canUpdate,
  ...(m.reason ? { reason: m.reason } : {}),
  ...(m.reasonCode ? { reasonCode: m.reasonCode } : {}),
  ...(m.reasonAt ? { reasonAt: m.reasonAt } : {}),
})

/** The plan as `sideby update --json` and the Panel show it (schemas/update.json). */
export function shownPlan(plan: UpdatePlan) {
  return {
    current: plan.current,
    latest: plan.latest,
    available: plan.available,
    method: shownMethod(plan.method),
    command: plan.command,
    canRun: plan.canRun,
    releaseNotes: plan.releaseNotes,
    ...(plan.skill ? { skillUpdate: plan.skill } : {}),
    ...(plan.orcaPlugin ? { orcaPluginUpdate: plan.orcaPlugin } : {}),
  }
}

/** What an Update does to the installed sideby skill (spec §3.23, ADR-0021 amendment 2026-10-17). */
export interface SkillUpdatePlan {
  /** Versions of the installed skills (`null`: one without a version). */
  installed: (string | null)[]
  /** Some installed skill is for an older version than the one sideby will run (a newer one is not outdated). */
  outdated: boolean
  command: string
  /** False when sideby must not run it; `reason` says why and the user runs `command` where it belongs. */
  canRun: boolean
  reason?: string
  reasonCode?: ReasonCode
  /** The git repository that owns the skill (`skill-in-git`). */
  reasonAt?: string
}

/** The skill part of an Update toward `target`; null when no sideby skill is installed. Reads two files. */
export async function skillUpdatePlan(home: string, target: string): Promise<SkillUpdatePlan | null> {
  const skills = await installedSkills(home)
  if (!skills.length) return null
  const installed = skills.map((s) => s.version)
  const plan: SkillUpdatePlan = {
    installed,
    outdated: installed.some((v) => skillIsBehind(v, target)),
    command: SKILL_UPDATE.join(' '),
    canRun: true,
  }
  for (const s of skills) {
    // A git repository owns the skill unless the skills tool records installing it there (spec §3.23).
    const root = await skillOwnerRepo(s.dir)
    if (root) {
      const at = root.startsWith(home) ? `~${root.slice(home.length)}` : root
      return {
        ...plan,
        command: SKILL_UPDATE_SHOWN,
        canRun: false,
        reason: `the skill is in the git repository ${at}, so sideby leaves it alone; update it where that repository comes from`,
        reasonCode: 'skill-in-git',
        reasonAt: at,
      }
    }
  }
  return plan
}

/** Asks the registry now (whatever the switches say: the user asked) and returns what an Update would do. */
export async function planUpdate(paths: Paths, env: Env): Promise<UpdatePlan> {
  const latest = await fetchLatest(env)
  const at = deps().now().toISOString()
  await updateUpdateCache(paths, { checkedAt: at, triedAt: at, latest }).catch(() => {})
  const method = await installMethod(env)
  const plan = planFrom(method, packageVersion(), latest, env)
  const target = plan.available ? latest : plan.current
  const [skill, orcaPlugin] = await Promise.all([
    skillUpdatePlan(paths.home, target).catch(() => null),
    method.kind === 'local'
      ? Promise.resolve(null)
      : orcaPluginUpdatePlan(paths.home, target, env, { packageDir: method.packageDir }).catch(() => null),
  ])
  return {
    ...plan,
    ...(skill ? { skill } : {}),
    ...(orcaPlugin ? { orcaPlugin } : {}),
  }
}

/**
 * The plan of `sideby update --skill`: the installed skill toward this version, never the CLI. Asks no registry: what
 * it says of a newer CLI comes from the last Update Check.
 */
export async function planSkillUpdate(paths: Paths, env: Env): Promise<UpdatePlan> {
  const current = packageVersion()
  const cache = await readUpdateCache(paths).catch((): UpdateCache => ({}))
  const plan = planFrom(await installMethod(env), current, cache.latest ?? current, env)
  const skill = await skillUpdatePlan(paths.home, current).catch(() => null)
  return skill ? { ...plan, skill } : plan
}

/** Updates the installed sideby skill when the plan says it is outdated and sideby may; null when it did nothing. */
export async function applySkillUpdate(
  plan: SkillUpdatePlan | undefined,
  env: Env,
  onOutput?: (text: string) => void,
): Promise<{ ok: boolean; message: string } | null> {
  return runSkillUpdate(deps(), plan, env, onOutput)
}

/**
 * Updates only the sideby skill, for a CLI that is already current (`sideby update`, the Panel, Auto Update). Holds
 * the same lock as an Update, so a skill update never runs beside one; null when there was nothing to do.
 */
export async function applySkillOnly(
  paths: Paths,
  plan: SkillUpdatePlan | undefined,
  env: Env,
  onOutput?: (text: string) => void,
): Promise<{ ok: boolean; message: string; busy?: boolean } | null> {
  if (!plan?.outdated || !plan.canRun) return null
  const release = await takeLock(paths, 'update-install.lock').catch(() => null)
  if (!release)
    return {
      ok: false,
      busy: true,
      message: 'another sideby update is running; wait for it to finish, then run `sideby update` again',
    }
  try {
    return await applySkillUpdate(plan, env, onOutput)
  } finally {
    await release().catch(() => {})
  }
}

/** WHY: persists or clears Orca plugin approval/failure state in update.json so Auto Update and Panel reloads retain it (ADR-0119). */
export async function recordOrcaPluginOutcome(
  paths: Paths,
  outcome: {
    orcaPluginStatus?: string
    orcaPluginUpdated?: boolean
    orcaPluginMessage?: string
    orcaPluginApprovalCommand?: string
    orcaPluginApprovalDetails?: string
    targetVersion?: string
  },
): Promise<void> {
  if (!outcome.orcaPluginStatus) return
  const ok = outcome.orcaPluginStatus === 'updated' || outcome.orcaPluginStatus === 'up-to-date'
  if (ok) {
    await updateUpdateCache(paths, { orcaPlugin: undefined }).catch(() => {})
    return
  }
  await updateUpdateCache(paths, {
    orcaPlugin: {
      at: deps().now().toISOString(),
      ok: false,
      status: outcome.orcaPluginStatus,
      message: outcome.orcaPluginMessage ?? 'Orca sideby-sessions plugin could not be updated',
      ...(outcome.targetVersion ? { to: outcome.targetVersion } : {}),
      ...(outcome.orcaPluginApprovalCommand ? { command: outcome.orcaPluginApprovalCommand } : {}),
      ...(outcome.orcaPluginApprovalDetails ? { details: outcome.orcaPluginApprovalDetails } : {}),
    },
  }).catch(() => {})
}

/** WHY: standalone Orca plugin catch-up under `update-install.lock` so it never races an active install or switch (ADR-0119). */
export async function applyOrcaPluginOnly(
  paths: Paths,
  env: Env,
  opts: { packageDir?: string; targetVersion?: string } = {},
): Promise<{
  ok: boolean
  busy?: boolean
  status?: OrcaPluginRefreshResult['status']
  message: string
  command?: string
  details?: string
}> {
  const release = await takeLock(paths, 'update-install.lock').catch(() => null)
  if (!release) {
    return {
      ok: false,
      busy: true,
      message: 'another sideby update is running; wait for it to finish, then run `sideby update` again',
    }
  }
  try {
    const d = deps()
    const pkgDir = opts.packageDir ?? (await d.packageDir().catch(() => undefined))
    const refresh = d.refreshOrcaPlugin ?? refreshOrcaPlugin
    const res = await refresh(paths.home, env, {
      ...(pkgDir ? { packageDir: pkgDir } : {}),
      ...(opts.targetVersion ? { targetVersion: opts.targetVersion } : {}),
    })
    const ok = res.status === 'updated' || res.status === 'up-to-date' || res.status === 'not-installed'
    if (res.status !== 'not-installed') {
      await recordOrcaPluginOutcome(paths, {
        orcaPluginStatus: res.status,
        ...(res.status === 'updated' ? { orcaPluginUpdated: true } : ok ? {} : { orcaPluginUpdated: false }),
        ...(res.message ? { orcaPluginMessage: res.message } : {}),
        ...(res.command ? { orcaPluginApprovalCommand: res.command } : {}),
        ...(res.details ? { orcaPluginApprovalDetails: res.details } : {}),
        ...(opts.targetVersion ? { targetVersion: opts.targetVersion } : {}),
      })
    }
    return {
      ok,
      status: res.status,
      message: res.message ?? 'Orca sideby-sessions plugin checked',
      ...(res.command ? { command: res.command } : {}),
      ...(res.details ? { details: res.details } : {}),
    }
  } finally {
    await release().catch(() => {})
  }
}

export interface UpdateResult {
  ok: boolean
  /** Exit code of the install command; absent when it did not run. */
  code?: number
  output: string
  message: string
  /** A background Panel was running and is starting again from the new code. */
  restartedPanel: boolean
  /** The desktop app was installed and `sideby app install` ran again from the new code. */
  refreshedApp: boolean
  /** A login item was installed (spec §3.29) and `sideby autostart --refresh` ran from the new code; absent without one. */
  refreshedAutostart?: boolean
  /** WHY: distinguishes updated, up-to-date, source-moved, approval-required, and failed; absent when not installed (ADR-0119). */
  orcaPluginStatus?: Exclude<OrcaPluginRefreshResult['status'], 'not-installed'>
  orcaPluginUpdated?: boolean
  orcaPluginMessage?: string
  orcaPluginApprovalCommand?: string
  orcaPluginApprovalDetails?: string
  /** Another Update held the lock; nothing ran. */
  busy?: boolean
  /** The installed sideby skill was updated too (true), or that failed (false); absent when it was not tried. */
  skillUpdated?: boolean
  skillMessage?: string
  /** With `skillSync: 'background'`: the `sideby update --skill --yes` that updates the skill started on its own. */
  skillSyncStarted?: boolean
}

/**
 * Runs the Update the plan names, then what follows an install (after-install.ts): the desktop app and the login item
 * are written again from the new code where installed, the skill follows, and a running background Panel starts again
 * from the new code, last. The caller has shown the plan and got a confirmation (or this is an Auto Update). One
 * Update runs at a time on this machine (the CLI, a Panel and an Auto Update share the lock). `panelPort` gives the
 * port of the background Panel to restart, or null when none runs. A successful Update is recorded as said, so no
 * notice for it follows.
 */
export async function applyUpdate(
  paths: Paths,
  plan: UpdatePlan,
  env: Env,
  opts: {
    onOutput?: (text: string) => void
    panelPort?: () => Promise<number | null>
    /** `background` (the Panel): the new code updates the skill on its own; see `AfterInstallOptions.skillSync`. */
    skillSync?: 'wait' | 'background'
  } = {},
): Promise<UpdateResult> {
  const cmd = updateCommand(plan.method, plan.latest, env)
  const fail = (message: string, extra: Partial<UpdateResult> = {}): UpdateResult => ({
    ok: false,
    output: '',
    message,
    restartedPanel: false,
    refreshedApp: false,
    ...extra,
  })
  if (!cmd.run)
    return fail(
      `sideby cannot update itself: ${plan.method.reason ?? 'unknown install'}; run \`${cmd.text}\` yourself`,
    )
  const release = await takeLock(paths, 'update-install.lock').catch(() => null)
  if (!release)
    return fail('another sideby update is running; wait for it to finish, then run `sideby update` again', {
      busy: true,
    })
  let released = false
  const free = async () => {
    if (released) return
    released = true
    await release().catch(() => {})
  }
  try {
    const d = deps()
    const r = await d.exec(cmd.run.file, cmd.run.args, {
      env,
      ...(opts.onOutput ? { onOutput: opts.onOutput } : {}),
    })
    if (r.code !== 0)
      return fail(
        `\`${cmd.text}\` failed (exit ${r.code}); nothing else was changed. Run it yourself to see why${
          env.SIDEBY_UPDATE_REGISTRY ? ' (a mirror may not have this version yet)' : ''
        }`,
        { code: r.code, output: r.output },
      )
    await updateUpdateCache(paths, {
      notified: { version: plan.latest, at: d.now().toISOString() },
    }).catch(() => {})
    // WHY: re-resolve packageDir after install so pnpm/bun versioned symlink moves do not trigger false source-moved (ADR-0119).
    const postPkgDir = await resolvePostInstallPackageDir(d, plan.method, env)
    // The skill teaches agents this version's commands, so it follows the CLI; a failure there keeps the Update.
    const after = await afterInstall(d, env, {
      home: paths.home,
      release: free,
      app: true,
      packageDir: postPkgDir,
      targetVersion: plan.latest,
      skill: { plan: plan.skill },
      ...(opts.skillSync ? { skillSync: opts.skillSync } : {}),
      ...(opts.panelPort ? { panelPort: opts.panelPort } : {}),
      ...(opts.onOutput ? { onOutput: opts.onOutput } : {}),
    })
    await recordOrcaPluginOutcome(paths, { ...after, targetVersion: plan.latest })
    return {
      ok: true,
      code: 0,
      output: r.output,
      message: `updated sideby from ${plan.current} to ${plan.latest}`,
      ...after,
    }
  } finally {
    await free()
  }
}

/** What keeps an Auto Update from installing `plan` until the user acts (an install it cannot update, a major version). */
export function lastingBlocker(plan: UpdatePlan): string | null {
  if (!plan.available) return 'already up to date'
  if (!plan.canRun)
    return `${plan.method.reason ?? 'this install cannot update itself'}; run \`${plan.command}\` yourself`
  if (!sameLine(plan.current, plan.latest))
    return `${plan.latest} is a new major version; update by hand with \`sideby update\``
  return null
}

/**
 * Whether an Auto Update may install `plan` now (spec §3.23), and if not, why. Running sessions are looked up
 * last because that removes records of ended processes.
 */
export async function autoUpdateBlocker(paths: Paths, plan: UpdatePlan): Promise<string | null> {
  const lasting = lastingBlocker(plan)
  if (lasting) return lasting
  const running = await runningSessions(paths)
  if (running.length) return `a session is running (pid ${running.join(', ')})`
  return null
}

/**
 * The skill half of Auto Update (spec §3.23): with the CLI current, a skill behind it is updated alone and the result
 * recorded once per version, so a failure waits a day.
 */
async function skillAutoSync(
  paths: Paths,
  env: Env,
  config: UpdateSettings,
  cache: UpdateCache,
  current: string,
  now: Date,
): Promise<void> {
  const plan = await skillUpdatePlan(paths.home, current).catch(() => null)
  if (!skillAutoPending(cache, current, config, skillBehind(plan, current), now)) return
  const r = await applySkillOnly(paths, plan ?? undefined, env)
  // A manual Update holding the lock is not a failure; the next command looks again.
  if (!r || r.busy) return
  await updateUpdateCache(paths, {
    skillAuto: { to: current, at: deps().now().toISOString(), ok: r.ok, message: r.message },
  })
}

async function resolvePostInstallPackageDir(d: UpdateDeps, method: InstallMethod, env: Env): Promise<string> {
  if (d.packageDir !== realDeps.packageDir) return d.packageDir().catch(() => method.packageDir)
  if (method.kind === 'npm' && method.prefix) {
    return realpath(join(method.prefix, 'lib', 'node_modules', 'sideby')).catch(() => method.packageDir)
  }
  if (method.kind === 'pnpm' || method.kind === 'bun') {
    const bin = await which('sideby', env).catch(() => null)
    if (bin) {
      const realBin = await realpath(bin).catch(() => null)
      if (realBin) {
        for (let dir = dirname(realBin), i = 0; i < 6; i++) {
          const raw = await readFile(join(dir, 'package.json'), 'utf8').catch(() => null)
          if (raw) {
            try {
              if ((JSON.parse(raw) as { name?: unknown }).name === 'sideby') return dir
            } catch {}
          }
          const up = dirname(dir)
          if (up === dir) break
          dir = up
        }
      }
    }
  }
  return method.packageDir
}

/** WHY: clears cached Orca plugin warnings after an explicit install, update, or uninstall (ADR-0119). */
export async function clearOrcaPluginNotice(paths: Paths): Promise<void> {
  await updateUpdateCache(paths, { orcaPlugin: undefined, orcaPluginAuto: undefined }).catch(() => {})
}

/**
 * WHY: default-on local catch-up sync for an installed Orca plugin behind the running CLI (ADR-0119):
 * after external CLI upgrades or an earlier refresh while Orca was closed, refreshes without `--approve`.
 */
export async function orcaPluginAutoSync(
  paths: Paths,
  env: Env,
  config: UpdateSettings,
  cache: UpdateCache,
  current: string,
  now: Date,
): Promise<void> {
  const method = await installMethod(env).catch(() => null)
  if (!method || method.kind === 'local') return
  const plan = await orcaPluginUpdatePlan(paths.home, current, env, {
    packageDir: method.packageDir,
  }).catch(() => null)
  // WHY: persist source-moved so repeated `--json` calls do not keep spawning update-check (ADR-0119).
  if (
    !(config.update?.auto === true && isNewer(cache.latest, current)) &&
    plan?.outdated &&
    plan.sourceMoved &&
    !plan.canRun
  ) {
    const prev = cache.orcaPlugin
    if (!prev || prev.ok || (prev.to && prev.to !== current) || age(prev.at, now) >= AUTO_RETRY_MS) {
      await recordOrcaPluginOutcome(paths, {
        orcaPluginStatus: 'source-moved',
        orcaPluginUpdated: false,
        orcaPluginMessage: `Orca sideby-sessions plugin ${plan.reason ?? 'points to another folder'}`,
        orcaPluginApprovalCommand: plan.command,
        targetVersion: current,
      })
    }
    return
  }
  if (!orcaPluginAutoPending(cache, current, config, orcaPluginBehind(plan), now)) return
  const r = await applyOrcaPluginOnly(paths, env, {
    packageDir: method.packageDir,
    targetVersion: current,
  })
  if (r.busy || r.status === 'not-installed') return
  if (r.status === 'updated') {
    await updateUpdateCache(paths, {
      orcaPluginAuto: { to: current, at: deps().now().toISOString(), ok: true, message: r.message },
    }).catch(() => {})
  }
}

/**
 * Body of the detached `sideby update-check`: an Update Check when one is due, then an Auto Update when config
 * `update.auto` is on and nothing blocks it. Only one runs at a time; it never throws.
 */
export async function backgroundCheck(
  paths: Paths,
  env: Env,
  config: UpdateSettings,
  panelPort: () => Promise<number | null>,
): Promise<void> {
  if (checksOff(env, config)) return
  const release = await takeLock(paths, 'update.lock').catch(() => null)
  if (!release) return
  try {
    const now = deps().now()
    let cache = await readUpdateCache(paths)
    if (checkDue(cache, now)) cache = await refreshUpdateCheck(paths, env)
    const current = packageVersion()
    if (!autoPending(cache, current, config, now)) {
      await skillAutoSync(paths, env, config, cache, current, now)
      await orcaPluginAutoSync(paths, env, config, await readUpdateCache(paths), current, now)
      return
    }
    // The skill teaches agents the new version's commands, so an Auto Update carries it as `sideby update` does.
    const skill = await skillUpdatePlan(paths.home, cache.latest!).catch(() => null)
    const plan = {
      ...planFrom(await installMethod(env), current, cache.latest!, env),
      ...(skill ? { skill } : {}),
    }
    await updateUpdateCache(paths, { autoTriedAt: now.toISOString() })
    // A blocker only the user can lift is said once and looked at again a day later, like a failed install; a
    // running session only delays it (the next look is within the hour).
    const lasting = lastingBlocker(plan)
    if (lasting) {
      await updateUpdateCache(paths, {
        auto: { from: current, to: plan.latest, at: now.toISOString(), ok: false, message: lasting },
      })
      return
    }
    if (await autoUpdateBlocker(paths, plan)) return
    const r = await applyUpdate(paths, plan, env, { panelPort })
    // A manual Update holding the lock is not a failed Auto Update; the next look comes within the hour.
    if (r.busy) return
    await updateUpdateCache(paths, {
      auto: { from: current, to: plan.latest, at: deps().now().toISOString(), ok: r.ok, message: r.message },
    })
  } catch {
    // a background check is best effort
  } finally {
    await release().catch(() => {})
  }
}
