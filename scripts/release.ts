// `pnpm release <patch|minor>` (docs/release.md): the daily release in one command. It tags the version with
// `npm version`, pushes the tag (release.yml checks and publishes it), waits until the registry serves it, and then
// puts the npm package back behind the global `sideby` when a Local Build (ADR-0024) was running there, so the
// maintainer runs what was published rather than an older checkout. It never publishes by itself.
import { execFileSync, spawnSync } from 'node:child_process'
import { readlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { proxyFor } from '../src/core/egress.ts'
import { npmEnv } from '../src/core/local-build.ts'
import { compareVersions, DEFAULT_REGISTRY, fetchLatest } from '../src/core/update.ts'
import type { Env } from '../src/types.ts'
import { dirs, globalPkg, kind, type LocalDirs, localOff, pkgDir } from './local.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const BUMPS = ['patch', 'minor'] as const
/** How long to wait for the registry: release.yml runs `pnpm check` before it publishes. */
const WAIT_MS = 25 * 60_000
const POLL_MS = 15_000
const PACKUMENT_ACCEPT = 'application/vnd.npm.install-v1+json'
const PACKUMENT_TIMEOUT_MS = 10_000
const INSTALL_ATTEMPTS = 21
const ETARGET_RE = /\b(?:ETARGET|notarget)\b/

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()

function step(cmd: string, args: string[]): void {
  console.log(`$ ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' })
  if (r.status !== 0)
    throw new Error(`\`${cmd} ${args.join(' ')}\` failed; fix it and run pnpm release again`)
}

/** Why the checkout cannot be released now, or null. */
export function releaseProblem(s: {
  branch: string
  dirty: string
  behind: number
  /** The main worktree's folder when this checkout is a linked worktree, else null. */
  mainWorktree?: string | null
}): string | null {
  // Switching a linked worktree to main would hold main there, and the main worktree could not return to it.
  if (s.mainWorktree)
    return `this is a linked worktree; release from the main worktree ${s.mainWorktree} and do not switch branches here (if it is not on main, stop and ask)`
  if (s.branch !== 'main') return `releases go from main, and this is ${s.branch}; switch to main first`
  if (s.dirty) return 'the working tree has changes; commit or stash them first'
  if (s.behind) return `main is ${s.behind} commit(s) behind origin/main; pull first`
  return null
}

function mainWorktreeIfLinked(): string | null {
  const [gitDir, common] = git('rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir').split(
    '\n',
  )
  if (gitDir === common) return null
  const first = git('worktree', 'list', '--porcelain').split('\n')[0]
  return first ? first.replace(/^worktree /, '') : (common ?? null)
}

/** Whether the global sideby runs the Local Build of `pnpm local`. */
async function localBuildLive(): Promise<boolean> {
  const d = dirs()
  return (await kind(globalPkg(d))) === 'link' && (await readlink(globalPkg(d))) === pkgDir(d)
}

function npmRegistry(env: Env): string {
  const r = spawnSync('npm', ['config', 'get', 'registry'], {
    encoding: 'utf8',
    env: npmEnv(env),
    timeout: PACKUMENT_TIMEOUT_MS,
  })
  const out = r.status === 0 ? r.stdout.trim().split('\n').at(-1)?.trim() : ''
  const base = out && /^https?:\/\//i.test(out) ? out : env.SIDEBY_UPDATE_REGISTRY || DEFAULT_REGISTRY
  return base.replace(/\/+$/, '')
}

// WHY: `/-/package/sideby/dist-tags` is uncached (DYNAMIC) while `/sideby` (the abbreviated packument
// `npm install` fetches) carries `max-age=300` at the CDN and in `~/.npm/_cacache`.
export async function packumentHasVersion(
  version: string,
  registry: string,
  env: Env = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  const url = `${registry.replace(/\/+$/, '')}/sideby`
  if (proxyFor(url, env)) return true
  try {
    const res = await fetchFn(url, {
      headers: { accept: PACKUMENT_ACCEPT },
      signal: AbortSignal.timeout(PACKUMENT_TIMEOUT_MS),
    })
    if (!res.ok) return false
    const body = (await res.json().catch(() => null)) as { versions?: unknown } | null
    return Boolean(
      body?.versions &&
        typeof body.versions === 'object' &&
        !Array.isArray(body.versions) &&
        Object.hasOwn(body.versions, version),
    )
  } catch {
    return false
  }
}

export async function waitForRegistry(
  version: string,
  deps: {
    latest?: () => Promise<string | null>
    packumentReady?: (target: string) => Promise<boolean>
    now?: () => number
    sleep?: (ms: number) => Promise<void>
    log?: (line: string) => void
    waitMs?: number
    pollMs?: number
  } = {},
): Promise<boolean> {
  const now = deps.now ?? Date.now
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const log = deps.log ?? console.log
  const latest = deps.latest ?? (() => fetchLatest(process.env).catch(() => null))
  let cachedRegistry: string | undefined
  const packumentReady =
    deps.packumentReady ??
    ((target: string) => {
      if (cachedRegistry === undefined) cachedRegistry = npmRegistry(process.env)
      return packumentHasVersion(target, cachedRegistry, process.env)
    })
  const until = now() + (deps.waitMs ?? WAIT_MS)
  const pollMs = deps.pollMs ?? POLL_MS
  while (now() < until) {
    const got = await latest()
    const cmp = got === null ? null : compareVersions(got, version)
    const tagged = cmp !== null && cmp >= 0
    if (tagged && got !== null && (await packumentReady(got))) return true
    log(
      tagged
        ? `waiting for npm's install metadata to serve ${got}…`
        : `waiting for npm to serve ${version} (release.yml checks, builds and publishes it)…`,
    )
    await sleep(pollMs)
  }
  return false
}

export async function switchToNpm(
  version: string,
  d: LocalDirs,
  deps: {
    off?: typeof localOff
    env?: Env
    sleep?: (ms: number) => Promise<void>
    log?: (line: string) => void
    write?: (text: string) => void
    maxAttempts?: number
    pollMs?: number
  } = {},
): Promise<void> {
  const off = deps.off ?? localOff
  const env: Env = { ...(deps.env ?? process.env), npm_config_prefer_online: 'true' }
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  const log = deps.log ?? console.log
  const write = deps.write ?? ((t: string) => process.stdout.write(t))
  const maxAttempts = deps.maxAttempts ?? INSTALL_ATTEMPTS
  const pollMs = deps.pollMs ?? POLL_MS
  for (let attempt = 1; ; attempt++) {
    let output = ''
    try {
      await off(d, {
        env,
        onOutput: (t) => {
          output += t
          write(t)
        },
      })
      return
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (attempt >= maxAttempts || !ETARGET_RE.test(`${output}\n${msg}`)) throw err
      log(`npm's cache has not served ${version} yet; retrying in ${pollMs / 1000}s…`)
      await sleep(pollMs)
    }
  }
}

async function main(argv: string[]): Promise<void> {
  const bump = argv[0] as (typeof BUMPS)[number]
  if (!BUMPS.includes(bump)) throw new Error('usage: pnpm release <patch|minor>  (minor for new features)')
  git('fetch', '-q', 'origin')
  const problem = releaseProblem({
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    dirty: git('status', '--porcelain'),
    behind: Number(git('rev-list', '--count', 'HEAD..origin/main')),
    mainWorktree: mainWorktreeIfLinked(),
  })
  if (problem) throw new Error(problem)
  step('npm', ['version', bump, '-m', '🔖 chore(release): v%s'])
  const version = (JSON.parse(git('show', 'HEAD:package.json')) as { version: string }).version
  // Only this release's tag: --follow-tags would also push any other annotated tag reachable from main.
  step('git', ['push', '--atomic', 'origin', 'main', `refs/tags/v${version}`])
  if (!(await waitForRegistry(version)))
    throw new Error(
      `npm did not serve ${version} within ${WAIT_MS / 60_000} minutes; look at the Release workflow on GitHub, then run \`pnpm local --off\` once it is published`,
    )
  console.log(`sideby ${version} is published.`)
  if (await localBuildLive()) await switchToNpm(version, dirs())
  else console.log('The global sideby is not a Local Build; `sideby update` installs the new version.')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`pnpm release: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
