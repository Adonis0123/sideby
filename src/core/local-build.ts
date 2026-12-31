// Switching the global `sideby` between a Local Build and the npm package (ADR-0024). `pnpm local` builds and calls
// these; `sideby local` and the Panel's version popover switch between the newest Local Build and npm without the
// checkout. Only an npm global install is handled: `<prefix>/lib/node_modules/sideby` is the folder every caller
// resolves, a link to `<dev>/pkg` while a Local Build runs.
import { lstat, mkdir, readFile, readlink, realpath, rename, rm, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { MENUBAR_AGENT } from '../menubar/agent.ts'
import type { Env } from '../types.ts'
import { afterInstall } from './after-install.ts'
import { type AutostartContext, refreshAutostart } from './autostart.ts'
import type { Paths } from './paths.ts'
import {
  compareVersions,
  fetchLatest,
  recordOrcaPluginOutcome,
  runProgram,
  takeInstallLock,
  updateMachine,
} from './update.ts'
import { type LocalBuild, parseLocalBuild } from './version.ts'

const BIN = 'dist/src/cli/main.js'

export interface LocalDirs {
  dev: string
  prefix: string
}

export const pkgDir = (d: LocalDirs) => join(d.dev, 'pkg')
export const globalPkg = (d: LocalDirs) => join(d.prefix, 'lib', 'node_modules', 'sideby')
const globalBin = (d: LocalDirs) => join(d.prefix, 'bin', 'sideby')

export const devDir = (env: Env) =>
  join(env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share'), 'sideby-dev')

// WHY: `pnpm -C <dir>` passes its `--dir` on in these variables, and npm would install into that directory.
export function npmEnv(env: Env): Env {
  if (!env.npm_config_user_agent?.startsWith('pnpm/')) return env
  const { npm_config_prefix: _prefix, npm_config_dir: _dir, ...rest } = env
  return rest
}

export async function localDirs(env: Env): Promise<LocalDirs | null> {
  const r = await runProgram('npm', ['prefix', '-g'], { env: npmEnv(env) }).catch(() => null)
  const prefix = r && r.code === 0 ? r.output.trim().split('\n').at(-1)?.trim() : ''
  return prefix ? { dev: devDir(env), prefix } : null
}

export async function kind(p: string): Promise<'link' | 'dir' | 'file' | null> {
  try {
    const s = await lstat(p)
    return s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : 'file'
  } catch {
    return null
  }
}

export async function linkGlobal(d: LocalDirs): Promise<string> {
  const target = globalPkg(d)
  const pkg = pkgDir(d)
  let did = 'the global sideby already runs the local build'
  const k = await kind(target)
  if (k !== 'link' || (await readlink(target)) !== pkg) {
    if (k === 'dir') {
      await rm(join(d.dev, 'npm'), { recursive: true, force: true })
      await rename(target, join(d.dev, 'npm'))
      did = `the npm package moved to ${join(d.dev, 'npm')}; the global sideby now runs the local build`
    } else {
      if (k) await rm(target, { force: true })
      did = 'the global sideby now runs the local build'
    }
    await mkdir(dirname(target), { recursive: true })
    await symlink(pkg, target, 'dir')
  }
  const bin = globalBin(d)
  const want = relative(dirname(bin), join(target, BIN))
  if ((await kind(bin)) !== 'link' || (await readlink(bin)) !== want) {
    await rm(bin, { force: true })
    await mkdir(dirname(bin), { recursive: true })
    await symlink(want, bin)
  }
  return did
}

export async function unlinkGlobal(d: LocalDirs): Promise<boolean> {
  const target = globalPkg(d)
  if ((await kind(target)) === 'link') await rm(target, { force: true })
  else if (await kind(target)) return true // a real package is already there
  if (!(await kind(join(d.dev, 'npm')))) return false
  try {
    await rename(join(d.dev, 'npm'), target)
  } catch (err) {
    // WHY: a global `sideby` that runs the Local Build beats none.
    await linkGlobal(d)
    throw err
  }
  return true
}

async function versionOf(dir: string): Promise<string | null> {
  try {
    const v = (JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { version?: unknown }).version
    return typeof v === 'string' ? v : null
  } catch {
    return null
  }
}

export const keptVersion = (d: LocalDirs) => versionOf(join(d.dev, 'npm'))

export function offPlan(kept: string | null, latest: string | null): 'restore' | 'install' {
  if (!kept) return 'install'
  if (!latest) return 'restore'
  return (compareVersions(kept, latest) ?? -1) >= 0 ? 'restore' : 'install'
}

/**
 * Whether the sideby in `dir` can read the user's config file (spec §3.10, ADR-0080): runs its `config get --json`,
 * which reads only that file, in `env` so `HOME` and `XDG_CONFIG_HOME` name the same file the user's sideby reads.
 * Null when it can, else what it said. A build older than the sideby that wrote the config may not: 0.41.2 and older
 * stop at a key they do not know.
 */
export async function configReadProblem(
  dir: string,
  env: Env,
  run: typeof runProgram = runProgram,
): Promise<string | null> {
  const r = await run(process.execPath, [join(dir, BIN), 'config', 'get', '--json'], {
    env: { ...env, SIDEBY_NO_UPDATE_NOTIFIER: '1' },
  }).catch((e: unknown) => ({ code: -1, output: e instanceof Error ? e.message : String(e) }))
  if (r.code === 0) return null
  const m = /"error":\s*("(?:[^"\\]|\\.)*")/.exec(r.output)
  let said = r.output.trim()
  if (m) {
    try {
      said = JSON.parse(m[1]!) as string
    } catch {}
  }
  return said.slice(0, 1000) || `it exited with code ${r.code}`
}

export const configReadRefusal = (who: string, problem: string, fix: string): string =>
  `${who} cannot read your sideby config, so the running build was kept. It said: ${problem}. If a newer sideby wrote that config, ${fix} If the config file itself is wrong, fix what the message names first.`

export const REBUILD_FIX =
  'this build is older than it: rebase the sideby checkout onto main (`git fetch origin && git rebase origin/main`) and run `pnpm local` again.'

export interface LocalStatus {
  running: 'local' | 'npm' | null
  local: (LocalBuild & { version: string }) | null
  kept: string | null
}

export async function localStatus(d: LocalDirs): Promise<LocalStatus> {
  const k = await kind(globalPkg(d))
  const running =
    k === 'link'
      ? (await readlink(globalPkg(d))) === pkgDir(d)
        ? 'local'
        : null
      : k === 'dir'
        ? 'npm'
        : null
  let local: LocalStatus['local'] = null
  try {
    const b = parseLocalBuild(JSON.parse(await readFile(join(pkgDir(d), 'dist', 'build.json'), 'utf8')))
    const version = await versionOf(pkgDir(d))
    if (b && version) local = { ...b, version }
  } catch {}
  return { running, local, kept: await keptVersion(d) }
}

export type LocalTarget = 'local' | 'npm'

export function switchBlocker(s: LocalStatus, to: LocalTarget): string | null {
  if (s.running === null)
    return 'the global sideby is not an npm global install; switching supports `npm install -g sideby` only'
  if (to === 'local' && !s.local)
    return 'there is no local build yet; run `pnpm local` in the sideby checkout'
  return null
}

export interface SwitchResult {
  ok: boolean
  message: string
  running: LocalStatus['running']
  unchanged?: boolean
  restartedPanel: boolean
  skillSynced?: boolean
  skillSyncStarted?: boolean
  busy?: boolean
  refreshedAutostart?: boolean
  orcaPluginStatus?: import('./after-install.ts').AfterInstallResult['orcaPluginStatus']
  orcaPluginUpdated?: boolean
  orcaPluginMessage?: string
  orcaPluginApprovalCommand?: string
  orcaPluginApprovalDetails?: string
}

async function refreshLoginItem(
  paths: Paths,
  d: LocalDirs,
  ctx: Partial<AutostartContext> = {},
): Promise<boolean | undefined> {
  const entry = await realpath(join(globalPkg(d), BIN)).catch(() => null)
  if (!entry) return undefined
  const agentCtx = { home: paths.home, launcher: { node: process.execPath, entry }, ...ctx }
  // The menu bar item (ADR-0034) records the same Node and entry; it is reported nowhere, like a failure here.
  await refreshAutostart(agentCtx, MENUBAR_AGENT)
  const r = await refreshAutostart(agentCtx)
  return r.state === 'on' || r.state === 'stale' ? r.rewritten : undefined
}

export async function switchLocal(
  paths: Paths,
  d: LocalDirs,
  to: LocalTarget,
  env: Env,
  opts: {
    panelPort?: () => Promise<number | null>
    onOutput?: (text: string) => void
    skillSync?: 'wait' | 'background'
    autostart?: Partial<AutostartContext>
  } = {},
): Promise<SwitchResult> {
  const before = await localStatus(d)
  const fail = (message: string, extra: Partial<SwitchResult> = {}): SwitchResult => ({
    ok: false,
    message,
    running: before.running,
    restartedPanel: false,
    ...extra,
  })
  const blocked = switchBlocker(before, to)
  if (blocked) return fail(blocked)
  if (before.running === to)
    return {
      ok: true,
      unchanged: true,
      message:
        to === 'local'
          ? 'the global sideby already runs the local build'
          : 'the global sideby already runs the npm package',
      running: to,
      restartedPanel: false,
    }
  const release = await takeInstallLock(paths)
  if (!release)
    return fail('a sideby update is running; wait for it to finish, then switch again', { busy: true })
  let released = false
  const free = async () => {
    if (released) return
    released = true
    await release().catch(() => {})
  }
  let message: string
  try {
    if (to === 'local') {
      const problem = await configReadProblem(pkgDir(d), env)
      if (problem) return fail(configReadRefusal('The local build', problem, REBUILD_FIX))
      await linkGlobal(d)
      message = `the global sideby runs the local build ${before.local?.commit ?? ''}`.trim()
    } else {
      const latest = await fetchLatest(env).catch(() => null)
      if (offPlan(before.kept, latest) === 'restore') {
        await unlinkGlobal(d)
        message = `the global sideby runs the npm package ${before.kept} again`
      } else {
        const want = latest ?? 'latest'
        // WHY: until npm swaps it, `sideby` must keep working: Orca refuses an agent whose command is missing, and a
        // Host's hooks run it by name. So the kept package goes back first, and npm replaces that one.
        try {
          if (!(await unlinkGlobal(d))) await rm(globalPkg(d), { force: true })
        } catch (err) {
          return fail(
            `the kept npm package could not be moved back (${(err as Error).message}); the local build stays`,
          )
        }
        const r = await runProgram('npm', ['install', '-g', `sideby@${want}`], {
          env: npmEnv(env),
          ...(opts.onOutput ? { onOutput: opts.onOutput } : {}),
        })
        if (r.code !== 0) {
          await linkGlobal(d)
          return fail(
            `\`npm install -g sideby@${want}\` failed (exit ${r.code}); the local build stays. Run it yourself to see why`,
          )
        }
        await rm(join(d.dev, 'npm'), { recursive: true, force: true })
        message = `the global sideby runs the npm package ${want}`
      }
    }
    const targetPkgDir = to === 'local' ? pkgDir(d) : globalPkg(d)
    const after = await afterInstall(updateMachine(), env, {
      home: paths.home,
      release: free,
      packageDir: targetPkgDir,
      autostart: () => refreshLoginItem(paths, d, opts.autostart),
      ...(to === 'npm' ? { skill: 'by-name' as const } : {}),
      ...(opts.skillSync ? { skillSync: opts.skillSync } : {}),
      ...(opts.panelPort ? { panelPort: opts.panelPort } : {}),
      ...(opts.onOutput ? { onOutput: opts.onOutput } : {}),
    })
    await recordOrcaPluginOutcome(paths, after)
    return {
      ok: true,
      message,
      running: to,
      restartedPanel: after.restartedPanel,
      ...(after.refreshedAutostart === undefined ? {} : { refreshedAutostart: after.refreshedAutostart }),
      ...(after.orcaPluginStatus === undefined ? {} : { orcaPluginStatus: after.orcaPluginStatus }),
      ...(after.orcaPluginUpdated === undefined ? {} : { orcaPluginUpdated: after.orcaPluginUpdated }),
      ...(after.orcaPluginMessage === undefined ? {} : { orcaPluginMessage: after.orcaPluginMessage }),
      ...(after.orcaPluginApprovalCommand === undefined
        ? {}
        : { orcaPluginApprovalCommand: after.orcaPluginApprovalCommand }),
      ...(after.orcaPluginApprovalDetails === undefined
        ? {}
        : { orcaPluginApprovalDetails: after.orcaPluginApprovalDetails }),
      ...(after.skillSynced === undefined ? {} : { skillSynced: after.skillSynced }),
      ...(after.skillSyncStarted === undefined ? {} : { skillSyncStarted: after.skillSyncStarted }),
    }
  } finally {
    await free()
  }
}
