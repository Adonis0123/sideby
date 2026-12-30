// WHY: the Update Check is one of only two requests sideby makes on its own (the other is Network Guard): one
// GET for the `latest` dist-tag that must carry nothing about the user (ADR-0021).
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
export const RETRY_INTERVAL_MS = 60 * 60 * 1000
export const AUTO_RETRY_MS = 24 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 5000
export const RELEASE_NOTES = (v: string) => `${REPO_URL}/releases/tag/v${v}`

export interface UpdateCache {
  checkedAt?: string
  triedAt?: string
  latest?: string
  autoTriedAt?: string
  notified?: { version: string; at: string }
  auto?: { from: string; to: string; at: string; ok: boolean; message: string; shown?: boolean }
  skillNotified?: { version: string; at: string }
  skillAuto?: { to: string; at: string; ok: boolean; message: string; shown?: boolean }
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
  orcaPluginAuto?: { to: string; at: string; ok: boolean; message: string; shown?: boolean }
  orcaPluginNotified?: { version: string; at: string }
}

export type ReasonCode =
  'local-build' | 'npx' | 'volta' | 'not-writable' | 'project' | 'source' | 'skill-in-git'

export type InstallKind = 'npm' | 'pnpm' | 'bun' | 'volta' | 'npx' | 'project' | 'source' | 'local'

export interface InstallMethod {
  kind: InstallKind
  packageDir: string
  canUpdate: boolean
  reason?: string
  reasonCode?: ReasonCode
  reasonAt?: string
  prefix?: string
}

// WHY: an npm update keeps the path, so a login item that already names this sideby needs no rewrite and is no failure.
export function autostartRefreshed(code: number | null, stdout: string): boolean {
  if (code !== 0) return false
  try {
    const r = JSON.parse(stdout) as { changed?: unknown; state?: unknown; current?: unknown } | null
    return r?.changed === true || (r?.state === 'on' && r.current === true)
  } catch {
    return false
  }
}

export interface UpdateDeps {
  fetch: typeof fetch
  now: () => Date
  packageDir: () => Promise<string>
  writable: (dir: string) => Promise<boolean>
  alive: (pid: number) => boolean
  exec: (
    file: string,
    args: readonly string[],
    opts: { env: Env; onOutput?: (text: string) => void },
  ) => Promise<{ code: number; output: string }>
  restartPanel: (env: Env, port: number) => Promise<boolean>
  startDetached: (file: string, args: readonly string[], env: Env) => Promise<boolean>
  appInstalled: (home: string, env: Env) => Promise<boolean>
  refreshApp: (env: Env) => Promise<boolean>
  autostartInstalled: (home: string, command?: LoginItemCommand) => Promise<boolean>
  refreshAutostart: (env: Env, command?: LoginItemCommand) => Promise<boolean>
  orcaShimInstalled?: (home: string, env: Env) => Promise<boolean>
  refreshOrcaShim?: (env: Env) => Promise<boolean>
  refreshOrcaPlugin?: (
    home: string,
    env: Env,
    opts?: { packageDir?: string; targetVersion?: string },
  ) => Promise<OrcaPluginRefreshResult>
}

export type LoginItemCommand = 'autostart' | 'menubar'

export async function ownPackageDir(): Promise<string> {
  const here = dirname(fileURLToPath(import.meta.url))
  for (const up of ['../..', '../../..']) {
    const dir = join(here, up)
    try {
      const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { name?: string }
      if (pkg.name === 'sideby') return await realpath(dir)
    } catch {}
  }
  return realpath(join(here, '../..'))
}

// WHY: Node's `fetch` ignores `HTTPS_PROXY`, so a check that needs the proxy would time out.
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
    // WHY: fixed words, since the error's own text may carry the proxy address with its password.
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
export function bindUpdateDeps(deps: Partial<UpdateDeps>): () => void {
  const before = override
  override = { ...override, ...deps }
  return () => {
    override = before
  }
}
const deps = (): UpdateDeps => ({ ...realDeps, ...override })

export const runProgram: UpdateDeps['exec'] = (file, args, opts) => deps().exec(file, args, opts)
export const updateMachine = (): UpdateDeps => deps()
export const takeInstallLock = (paths: Paths) => takeLock(paths, 'update-install.lock').catch(() => null)

export const isNewer = (latest: string | undefined, current: string): latest is string =>
  latest !== undefined && compareVersions(latest, current) === 1

export function sameLine(from: string, to: string): boolean {
  const a = parseVersion(from)?.core
  const b = parseVersion(to)?.core
  return Boolean(a && b && a[0] === b[0])
}

const set = (v: string | undefined) => v !== undefined && v !== '' && v !== '0' && v.toLowerCase() !== 'false'

export { inCi }

type UpdateSettings = { update?: { check?: boolean; auto?: boolean } }

export type ChecksOffCode = 'local-build' | 'env' | 'config' | 'ci'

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

export function checksOff(env: Env, config: UpdateSettings, local = localBuild() !== null): string | null {
  return checksOffWhy(env, config, local)?.text ?? null
}

function registryOf(env: Env): string {
  const base = (env.SIDEBY_UPDATE_REGISTRY || DEFAULT_REGISTRY).replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base))
    throw new Error(
      'SIDEBY_UPDATE_REGISTRY must be an http or https URL, such as https://registry.npmmirror.com',
    )
  return base
}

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

export async function updateUpdateCache(
  paths: Paths,
  change: Partial<UpdateCache> | ((now: UpdateCache) => Partial<UpdateCache>),
): Promise<UpdateCache> {
  // WHY: read again here, or a change decided from an older read drops what another process wrote since.
  const cur = await readUpdateCache(paths)
  const next = { ...cur, ...(typeof change === 'function' ? change(cur) : change) }
  await mkdir(paths.stateDir, { recursive: true, mode: 0o700 })
  await writeFileAtomic(cacheFile(paths), `${JSON.stringify(next, null, 2)}\n`, 0o600)
  return next
}

const age = (iso: string | undefined, now: Date) => (iso ? now.getTime() - Date.parse(iso) : Number.NaN)

export function checkDue(cache: UpdateCache, now: Date): boolean {
  return !(age(cache.checkedAt, now) < CHECK_INTERVAL_MS) && !(age(cache.triedAt, now) < RETRY_INTERVAL_MS)
}

export function autoPending(cache: UpdateCache, current: string, config: UpdateSettings, now: Date): boolean {
  if (config.update?.auto !== true || !isNewer(cache.latest, current)) return false
  if (age(cache.autoTriedAt, now) < RETRY_INTERVAL_MS) return false
  const a = cache.auto
  if (!a || a.to !== cache.latest) return true
  return !a.ok && !(age(a.at, now) < AUTO_RETRY_MS)
}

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

export async function refreshUpdateCheck(paths: Paths, env: Env): Promise<UpdateCache> {
  const at = deps().now().toISOString()
  try {
    const latest = await fetchLatest(env)
    return await updateUpdateCache(paths, { checkedAt: at, triedAt: at, latest })
  } catch {
    return updateUpdateCache(paths, { triedAt: at }).catch(() => readUpdateCache(paths))
  }
}

const LOCK_MAX_MS = 60 * 60 * 1000
const LOCK_WRITE_GRACE_MS = 60 * 1000
const LOCK_BEAT_MS = 15 * 1000
const LOCK_STALE_MS = 2 * 60 * 1000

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

export function noticeLine(cache: UpdateCache, current: string, now: Date): string | null {
  if (!isNewer(cache.latest, current)) return null
  const n = cache.notified
  if (n && n.version === cache.latest && age(n.at, now) < NOTICE_INTERVAL_MS) return null
  return `sideby ${cache.latest} is available (you have ${current}) · run \`sideby update\``
}

export function autoUpdateLine(cache: UpdateCache): string | null {
  const a = cache.auto
  if (!a || a.shown) return null
  return a.ok
    ? `sideby updated itself from ${a.from} to ${a.to} (${RELEASE_NOTES(a.to)})`
    : `sideby could not update itself to ${a.to}: ${a.message}`
}

export function skillAutoLine(cache: UpdateCache): string | null {
  const a = cache.skillAuto
  if (!a || a.shown) return null
  return a.ok
    ? `sideby updated the sideby skill agents read to ${a.to}`
    : `sideby could not update the sideby skill to ${a.to}: ${a.message}`
}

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

// WHY: waits when Auto Update will upgrade the CLI and the plugin together; a transient failure (Orca closed)
// is tried again after an hour, an `approval-required` one after a day (ADR-0119).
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

export interface SkillBehind {
  installed: string | null
  canRun: boolean
}

export const skillBehind = (plan: SkillUpdatePlan | null, current: string): SkillBehind | null =>
  plan?.outdated
    ? { installed: plan.installed.find((v) => skillIsBehind(v, current)) ?? null, canRun: plan.canRun }
    : null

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

// WHY: waits while a newer CLI is out: the skills tool fetches the default branch, ahead of this CLI.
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

export interface JsonNotice {
  update?: { current: string; latest: string; command: string; message: string }
  skill?: { installed: string | null; current: string; command: string; message: string }
}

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
  } catch {}
  if (p.includes('/_npx/'))
    return at('npx', {
      reason: 'it runs from the npx cache, which fetches a version per call',
      reasonCode: 'npx',
    })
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
  command: string
  canRun: boolean
  releaseNotes: string
  skill?: SkillUpdatePlan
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

export const shownMethod = (m: InstallMethod) => ({
  kind: m.kind,
  canUpdate: m.canUpdate,
  ...(m.reason ? { reason: m.reason } : {}),
  ...(m.reasonCode ? { reasonCode: m.reasonCode } : {}),
  ...(m.reasonAt ? { reasonAt: m.reasonAt } : {}),
})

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

export interface SkillUpdatePlan {
  installed: (string | null)[]
  outdated: boolean
  command: string
  canRun: boolean
  reason?: string
  reasonCode?: ReasonCode
  reasonAt?: string
}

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

export async function planSkillUpdate(paths: Paths, env: Env): Promise<UpdatePlan> {
  const current = packageVersion()
  const cache = await readUpdateCache(paths).catch((): UpdateCache => ({}))
  const plan = planFrom(await installMethod(env), current, cache.latest ?? current, env)
  const skill = await skillUpdatePlan(paths.home, current).catch(() => null)
  return skill ? { ...plan, skill } : plan
}

export async function applySkillUpdate(
  plan: SkillUpdatePlan | undefined,
  env: Env,
  onOutput?: (text: string) => void,
): Promise<{ ok: boolean; message: string } | null> {
  return runSkillUpdate(deps(), plan, env, onOutput)
}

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

// WHY: under `update-install.lock`, so it never races an install or a Local Build switch (ADR-0119).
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
  code?: number
  output: string
  message: string
  restartedPanel: boolean
  refreshedApp: boolean
  refreshedAutostart?: boolean
  orcaPluginStatus?: Exclude<OrcaPluginRefreshResult['status'], 'not-installed'>
  orcaPluginUpdated?: boolean
  orcaPluginMessage?: string
  orcaPluginApprovalCommand?: string
  orcaPluginApprovalDetails?: string
  busy?: boolean
  skillUpdated?: boolean
  skillMessage?: string
  skillSyncStarted?: boolean
}

export async function applyUpdate(
  paths: Paths,
  plan: UpdatePlan,
  env: Env,
  opts: {
    onOutput?: (text: string) => void
    panelPort?: () => Promise<number | null>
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

export function lastingBlocker(plan: UpdatePlan): string | null {
  if (!plan.available) return 'already up to date'
  if (!plan.canRun)
    return `${plan.method.reason ?? 'this install cannot update itself'}; run \`${plan.command}\` yourself`
  if (!sameLine(plan.current, plan.latest))
    return `${plan.latest} is a new major version; update by hand with \`sideby update\``
  return null
}

export async function autoUpdateBlocker(paths: Paths, plan: UpdatePlan): Promise<string | null> {
  const lasting = lastingBlocker(plan)
  if (lasting) return lasting
  const running = await runningSessions(paths)
  if (running.length) return `a session is running (pid ${running.join(', ')})`
  return null
}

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

export async function clearOrcaPluginNotice(paths: Paths): Promise<void> {
  await updateUpdateCache(paths, { orcaPlugin: undefined, orcaPluginAuto: undefined }).catch(() => {})
}

// WHY: never passes `--approve`: only the user may approve a changed plugin (ADR-0119).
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
    const skill = await skillUpdatePlan(paths.home, cache.latest!).catch(() => null)
    const plan = {
      ...planFrom(await installMethod(env), current, cache.latest!, env),
      ...(skill ? { skill } : {}),
    }
    await updateUpdateCache(paths, { autoTriedAt: now.toISOString() })
    const lasting = lastingBlocker(plan)
    if (lasting) {
      await updateUpdateCache(paths, {
        auto: { from: current, to: plan.latest, at: now.toISOString(), ok: false, message: lasting },
      })
      return
    }
    if (await autoUpdateBlocker(paths, plan)) return
    const r = await applyUpdate(paths, plan, env, { panelPort })
    if (r.busy) return
    await updateUpdateCache(paths, {
      auto: { from: current, to: plan.latest, at: deps().now().toISOString(), ok: r.ok, message: r.message },
    })
  } catch {
  } finally {
    await release().catch(() => {})
  }
}
