// `pnpm local` (ADR-0024): compiles this checkout's working tree aside and puts it behind the global `sideby`, so
// the Panel in a Portal and the CLI run the code an agent just changed. A build that does not compile or start is
// never switched in. `--back` swaps the previous build back; `--off` returns to the npm package, the newest one
// published when the copy kept aside is older (after a release, that copy is the version before it).
import { execFile, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  chmod,
  cp,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import {
  configReadProblem,
  configReadRefusal,
  devDir,
  globalPkg,
  keptVersion,
  kind,
  type LocalDirs,
  linkGlobal,
  npmEnv,
  offPlan,
  pkgDir,
  REBUILD_FIX,
  switchLocal,
  unlinkGlobal,
} from '../src/core/local-build.ts'
import type { Env } from '../src/types.ts'
import { moveOrcaPlugin } from './orca-plugin-move.ts'

export { globalPkg, keptVersion, kind, type LocalDirs, linkGlobal, offPlan, pkgDir, unlinkGlobal }

const run = promisify(execFile)
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const KEEP_OLD = 3
const BIN = 'dist/src/cli/main.js'

async function buildIdOf(dir: string): Promise<string> {
  try {
    const id = (JSON.parse(await readFile(join(dir, 'dist', 'build.json'), 'utf8')) as { id?: unknown }).id
    if (typeof id === 'string' && /^[\w.-]+$/.test(id)) return id
  } catch {
    // an unreadable build gets a name of its own below
  }
  return `unknown-${randomBytes(3).toString('hex')}`
}

/** What a published package holds besides `dist`: package.json and its `files`, read from it so the two never drift. */
export async function copiedFiles(root = ROOT): Promise<string[]> {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { files?: string[] }
  return ['package.json', ...(pkg.files ?? []).filter((f) => f !== 'dist')]
}

/** Moves the running build to `old/<id>` and `stage` into its place: two renames, never a half-written `pkg`. */
export async function switchIn(d: LocalDirs, stage: string): Promise<void> {
  const pkg = pkgDir(d)
  await mkdir(join(d.dev, 'old'), { recursive: true })
  if (await kind(pkg)) await rename(pkg, join(d.dev, 'old', await buildIdOf(pkg)))
  await rename(stage, pkg)
  const old = (await readdir(join(d.dev, 'old'))).sort()
  for (const name of old.slice(0, Math.max(0, old.length - KEEP_OLD)))
    await rm(join(d.dev, 'old', name), { recursive: true, force: true })
}

/**
 * Swaps the running build with the newest old one; false when there is none. `check` looks at the old build first and
 * returns why it may not run (it cannot read the config, ADR-0080); then nothing moves and that reason is thrown.
 */
export async function switchBack(
  d: LocalDirs,
  check?: (dir: string) => Promise<string | null>,
): Promise<boolean> {
  const old = (await readdir(join(d.dev, 'old')).catch(() => [] as string[])).sort()
  const prev = old.at(-1)
  if (!prev) return false
  const problem = await check?.(join(d.dev, 'old', prev))
  if (problem) throw new Error(problem)
  const swap = join(d.dev, `.back-${prev}`)
  await rename(join(d.dev, 'old', prev), swap)
  await switchIn(d, swap)
  return true
}

/** `pnpm local --off`: the global sideby runs the npm package again, the newest published one. */
export async function localOff(
  d: LocalDirs,
  opts: { env?: Env; onOutput?: (text: string) => void } = {},
): Promise<void> {
  const { resolvePaths } = await import('../src/core/paths.ts')
  const r = await switchLocal(resolvePaths(), d, 'npm', opts.env ?? process.env, {
    onOutput: opts.onOutput ?? ((t) => process.stdout.write(t)),
  })
  if (!r.ok) throw new Error(r.message)
  console.log(`${r.message[0]?.toUpperCase()}${r.message.slice(1)}.`)
  await restartPanel(['sideby'])
  await refreshLoginItem(join(globalPkg(d), BIN))
  // switchLocal ran `sideby update --skill --yes` of the npm code, which brings the skill to its version (spec §3.23).
  if (r.orcaPluginUpdated) console.log('The Orca sideby-sessions plugin was updated too.')
  else if (r.orcaPluginUpdated === false) {
    const paths = resolvePaths()
    if (
      await moveOrcaPlugin(d, globalPkg(d), opts.env ?? process.env, undefined, { home: paths.home }).catch(
        () => false,
      )
    ) {
      const { recordOrcaPluginOutcome } = await import('../src/core/update.ts')
      await recordOrcaPluginOutcome(paths, { orcaPluginStatus: 'updated', orcaPluginUpdated: true })
      console.log('The Orca sideby-sessions plugin was updated too.')
    } else if (r.orcaPluginMessage) console.log(r.orcaPluginMessage)
  }
  if (r.skillSynced === false)
    console.log('The sideby skill was not brought along; run `sideby update` to see why.')
}

/**
 * A login item (`sideby autostart on`, ADR-0029) records the sideby it starts; point an existing one at `entry`, the
 * sideby now in use. Never creates one; a failure only prints a note.
 */
async function refreshLoginItem(entry: string): Promise<void> {
  const { refreshAutostart } = await import('../src/core/autostart.ts')
  const { resolvePaths } = await import('../src/core/paths.ts')
  const real = await realpath(entry).catch(() => null)
  if (!real) return
  const ctx = { home: resolvePaths().home, launcher: { node: process.execPath, entry: real } }
  const { MENUBAR_AGENT } = await import('../src/menubar/agent.ts')
  const m = await refreshAutostart(ctx, MENUBAR_AGENT)
  // A rewrite whose load failed leaves the item on but not running; say so, with what to do.
  if (m.rewritten && !m.note) console.log('The menu bar item now runs it too.')
  else if (m.note && (m.state === 'on' || m.state === 'stale'))
    console.log(
      `The menu bar item may not be running: ${m.note}. Run \`sideby menubar on --yes\` to start it.`,
    )
  const r = await refreshAutostart(ctx)
  if (r.rewritten) console.log('The login item now starts it too.')
  else if (r.note && (r.state === 'on' || r.state === 'stale'))
    console.log(`The login item was not changed: ${r.note}`)
}

function askNpmPrefix(env: Env): string {
  const r = spawnSync('npm', ['prefix', '-g'], { encoding: 'utf8', env })
  return r.status === 0 ? r.stdout.trim() : ''
}

/**
 * The Local Build's folder and npm's global prefix. A prefix inside this checkout is refused: the switch would write
 * `bin/sideby` and `lib/node_modules/sideby` into the repository instead of the global install.
 */
export function dirs(env: Env = process.env, root = ROOT, npmPrefix = askNpmPrefix): LocalDirs {
  const prefix = npmPrefix(npmEnv(env))
  if (!prefix) throw new Error('`npm prefix -g` failed; is npm on PATH?')
  const rel = relative(resolve(root), resolve(prefix))
  if (rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)))
    throw new Error(
      `npm's global prefix (${prefix}) is inside this checkout, so the switch would write into the repository. ` +
        'Check `npm prefix -g` in a plain shell and the `prefix` set in your .npmrc or NPM_CONFIG_PREFIX, then run `pnpm local` again.',
    )
  return { dev: devDir(env), prefix }
}

/** Only an npm global install is handled (ADR-0024); pnpm, bun and Volta keep their own records. */
function refuseOtherManagers(d: LocalDirs): void {
  const p = d.prefix.split('\\').join('/')
  if (p.includes('/.volta/'))
    throw new Error('Volta manages the global sideby here; pnpm local supports npm only')
  if (spawnSync('which', ['sideby'], { encoding: 'utf8' }).stdout.match(/pnpm|\.bun\//))
    throw new Error('sideby on PATH comes from pnpm or bun; pnpm local supports an npm global install only')
}

async function git(args: string[]): Promise<string> {
  return (await run('git', args, { cwd: ROOT })).stdout.trim()
}

async function resolvePackageDir(name: string, fromDir: string): Promise<string | null> {
  const parts = name.split('/')
  for (let dir = resolve(fromDir); ; ) {
    if (basename(dir) !== 'node_modules') {
      const real = await realpath(join(dir, 'node_modules', ...parts)).catch(() => null)
      if (real) {
        const st = await stat(join(real, 'package.json')).catch(() => null)
        if (st?.isFile()) return real
      }
    }
    const up = dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

/**
 * WHY: copy each resolved runtime package once into `stage/node_modules/.local/<n>/package` and wire its
 * exact dependencies with relative symlinks in `package/node_modules` (ADR-0024). Unlike linking
 * `root/node_modules`, deleting a worktree never breaks a Local Build; unlike flat hoisting, every caller
 * keeps the exact package versions, aliases (including an aliased package depending on its own manifest name)
 * and cycles Node resolved in the checkout, with devDependencies out.
 */
export async function stageRuntimeDeps(root: string, stage: string): Promise<void> {
  const stagedByReal = new Map<string, string>()
  const storeRoot = join(stage, 'node_modules', '.local')
  let nextSlot = 0

  type PkgManifest = {
    dependencies?: Record<string, string>
    optionalDependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
    peerDependenciesMeta?: Record<string, { optional?: boolean }>
  }

  const readManifest = async (pkgRoot: string) =>
    JSON.parse(await readFile(join(pkgRoot, 'package.json'), 'utf8')) as PkgManifest

  const runtimeEntries = (pkg: PkgManifest): { name: string; optional: boolean }[] => {
    const byName = new Map<string, boolean>()
    for (const name of Object.keys(pkg.peerDependencies ?? {})) {
      byName.set(name, pkg.peerDependenciesMeta?.[name]?.optional === true)
    }
    for (const name of Object.keys(pkg.dependencies ?? {})) byName.set(name, false)
    for (const name of Object.keys(pkg.optionalDependencies ?? {})) byName.set(name, true)
    return [...byName.entries()].map(([name, optional]) => ({ name, optional }))
  }

  const linkDep = async (modulesDir: string, depName: string, targetDir: string) => {
    const linkPath = join(modulesDir, ...depName.split('/'))
    await mkdir(dirname(linkPath), { recursive: true })
    await symlink(relative(dirname(linkPath), targetDir), linkPath, 'dir')
  }

  const stagePackage = async (realPkg: string): Promise<string> => {
    const existing = stagedByReal.get(realPkg)
    if (existing) return existing
    const manifest = await readManifest(realPkg)
    const dest = join(storeRoot, String(nextSlot++), 'package')
    const slotModules = join(dest, 'node_modules')
    stagedByReal.set(realPkg, dest)
    const nestedModules = join(realPkg, 'node_modules')
    await mkdir(dirname(dest), { recursive: true })
    await cp(realPkg, dest, {
      recursive: true,
      dereference: true,
      filter: (src) => src !== nestedModules,
    })
    for (const { name, optional } of runtimeEntries(manifest)) {
      const childReal = await resolvePackageDir(name, realPkg)
      if (!childReal) {
        if (optional) continue
        throw new Error(`missing runtime dependency '${name}' in node_modules; run \`pnpm install\``)
      }
      const childStaged = await stagePackage(childReal)
      await linkDep(slotModules, name, childStaged)
    }
    return dest
  }

  const realRoot = await realpath(root)
  const rootManifest = await readManifest(realRoot)
  const rootModules = join(stage, 'node_modules')
  for (const { name, optional } of runtimeEntries(rootManifest)) {
    const childReal = await resolvePackageDir(name, realRoot)
    if (!childReal) {
      if (optional) continue
      throw new Error(`missing runtime dependency '${name}' in node_modules; run \`pnpm install\``)
    }
    const childStaged = await stagePackage(childReal)
    await linkDep(rootModules, name, childStaged)
  }
}

async function build(d: LocalDirs): Promise<{ stage: string; id: string; commit: string; dirty: boolean }> {
  const id = `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}-${randomBytes(3).toString('hex')}`
  const stage = join(d.dev, `.stage-${id}`)
  await mkdir(d.dev, { recursive: true })
  try {
    await run(
      join(ROOT, 'node_modules', '.bin', 'tsc'),
      ['-p', 'tsconfig.build.json', '--outDir', join(stage, 'dist')],
      {
        cwd: ROOT,
        maxBuffer: 16 << 20,
      },
    )
    // WHY: the Panel's page script has its own tsconfig, as in `pnpm build`; without it `sideby ui` cannot start.
    await run(
      join(ROOT, 'node_modules', '.bin', 'tsc'),
      ['-p', 'tsconfig.panel.json', '--noEmit', 'false', '--outDir', join(stage, 'dist')],
      { cwd: ROOT, maxBuffer: 16 << 20 },
    )
  } catch (e) {
    await rm(stage, { recursive: true, force: true })
    const out = (e as { stdout?: string }).stdout ?? ''
    throw new Error(`tsc failed; the running build was kept:\n${out.split('\n').slice(0, 20).join('\n')}`)
  }
  try {
    await chmod(join(stage, BIN), 0o755)
    for (const f of await copiedFiles())
      await cp(join(ROOT, f), join(stage, f), { recursive: true }).catch(() => {})
    const { renderOrcaPanelShared } = await import('./build-orca-panel.ts')
    await mkdir(join(stage, 'mods', 'orca', 'panel'), { recursive: true })
    await writeFile(join(stage, 'mods', 'orca', 'panel', 'shared.js'), renderOrcaPanelShared(), 'utf8')
    await stageRuntimeDeps(ROOT, stage)
    const commit = await git(['rev-parse', '--short', 'HEAD']).catch(() => '')
    const dirty = (await git(['status', '--porcelain']).catch(() => '')) !== ''
    const info = { id, local: true, commit, dirty, builtAt: new Date().toISOString() }
    await writeFile(join(stage, 'dist', 'build.json'), `${JSON.stringify(info)}\n`)
    const version = (JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as { version: string })
      .version
    const smoke = spawnSync(process.execPath, [join(stage, BIN), '--version'], {
      encoding: 'utf8',
      env: { ...process.env, SIDEBY_NO_UPDATE_NOTIFIER: '1' },
    })
    if (smoke.status !== 0 || !smoke.stdout.includes(version)) {
      throw new Error(
        `the new build did not start (sideby --version):\n${(smoke.stderr || smoke.stdout).slice(0, 2000)}`,
      )
    }
    // A build cut before a newer sideby wrote the config may stop at every command (ADR-0080): try it first.
    const problem = await configReadProblem(stage, process.env)
    if (problem) throw new Error(configReadRefusal('The new build', problem, REBUILD_FIX))
    return { stage, id, commit, dirty }
  } catch (e) {
    await rm(stage, { recursive: true, force: true })
    throw e
  }
}

/** A background Panel of the old build is replaced: `ui --background` from the new code stops it first. */
async function restartPanel(sideby: string[]): Promise<boolean> {
  const { resolvePaths } = await import('../src/core/paths.ts')
  const { backgroundPanelPort } = await import('../src/panel/background.ts')
  const port = await backgroundPanelPort(resolvePaths()).catch(() => null)
  if (port === null) return false
  const [file, ...pre] = sideby as [string, ...string[]]
  const r = spawnSync(file, [...pre, 'ui', '--background', '--no-open', '--port', String(port)], {
    stdio: 'ignore',
  })
  return r.status === 0
}

async function main(argv: string[]): Promise<void> {
  const d = dirs()
  if (argv.includes('--off')) return localOff(d)
  refuseOtherManagers(d)
  const { resolvePaths } = await import('../src/core/paths.ts')
  const { recordOrcaPluginOutcome, takeInstallLock } = await import('../src/core/update.ts')
  const { refreshOrcaPlugin } = await import('../src/core/orca-plugin.ts')
  const paths = resolvePaths()
  const release = await takeInstallLock(paths)
  if (!release) {
    throw new Error('another sideby update or local switch is running; wait for it to finish, then try again')
  }
  try {
    if (argv.includes('--back')) {
      const check = async (dir: string) => {
        const problem = await configReadProblem(dir, process.env)
        return (
          problem &&
          configReadRefusal(
            'The previous build',
            problem,
            'that build is older than it: stay on the running build, or remove the key it names with `sideby config unset <key> --yes` and run `pnpm local --back` again.',
          )
        )
      }
      if (!(await switchBack(d, check))) throw new Error(`no earlier local build in ${join(d.dev, 'old')}`)
      console.log(`Switched back to the previous local build (${await buildIdOf(pkgDir(d))}).`)
    } else {
      const b = await build(d)
      await switchIn(d, b.stage)
      console.log(
        `Local build ${b.commit || 'without git'}${b.dirty ? '+ (uncommitted changes)' : ''} is live.`,
      )
    }
    console.log(await linkGlobal(d))
    const activeEntry = join(pkgDir(d), BIN)
    await refreshLoginItem(activeEntry)
    const { orcaShimInstalled, refreshInstalledOrcaShim } = await import('../src/core/orca-shim.ts')
    if (await orcaShimInstalled(paths.home, process.env).catch(() => false)) {
      const shimRun = spawnSync(process.execPath, [activeEntry, 'orca', 'setup', '--refresh', '--json'], {
        encoding: 'utf8',
        env: { ...process.env, SIDEBY_NO_UPDATE_NOTIFIER: '1' },
      })
      let refreshed = false
      if (shimRun.status === 0) {
        try {
          refreshed = Boolean((JSON.parse(shimRun.stdout || '{}') as { shimWritten?: unknown }).shimWritten)
        } catch {
          refreshed = false
        }
      } else if (!argv.includes('--back')) {
        refreshed = await refreshInstalledOrcaShim(paths.home, process.env, {
          entryPath: activeEntry,
        }).catch(() => false)
      }
      if (refreshed) console.log('The installed Orca agy shim was updated too.')
    }
    let orcaPlugin = await refreshOrcaPlugin(paths.home, process.env, {
      packageDir: pkgDir(d),
    }).catch(() => null)
    if (
      (orcaPlugin?.status === 'source-moved' || orcaPlugin?.status === 'approval-required') &&
      (await moveOrcaPlugin(d, pkgDir(d), process.env, undefined, { home: paths.home }).catch(() => false))
    )
      orcaPlugin = { status: 'updated' }
    if (orcaPlugin && orcaPlugin.status !== 'not-installed') {
      await recordOrcaPluginOutcome(paths, {
        orcaPluginStatus: orcaPlugin.status,
        ...(orcaPlugin.status === 'updated'
          ? { orcaPluginUpdated: true }
          : orcaPlugin.status === 'up-to-date'
            ? {}
            : { orcaPluginUpdated: false }),
        ...(orcaPlugin.message ? { orcaPluginMessage: orcaPlugin.message } : {}),
        ...(orcaPlugin.command ? { orcaPluginApprovalCommand: orcaPlugin.command } : {}),
        ...(orcaPlugin.details ? { orcaPluginApprovalDetails: orcaPlugin.details } : {}),
      })
      if (orcaPlugin.status === 'updated') console.log('The Orca sideby-sessions plugin was updated too.')
      else if (orcaPlugin.status !== 'up-to-date' && orcaPlugin.message) console.log(orcaPlugin.message)
    }
  } finally {
    await release().catch(() => {})
  }
  if (await restartPanel([process.execPath, join(pkgDir(d), BIN)]))
    console.log('The background panel restarted with it.')
  console.log(
    'Open panels reload by themselves; a Portal loads it on its next request. Undo: pnpm local --back',
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`pnpm local: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
