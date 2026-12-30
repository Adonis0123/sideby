// WHY: every program sideby runs here goes through `DesktopDeps.exec`, so tests never start a real app.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, readdir, readFile, symlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { type DesktopAppDef, desktopDef, profileAppFor } from '../families/desktop.ts'
import type { LoadedPlugin } from '../plugins/loader.ts'
import type { Runtime } from '../runtime.ts'
import type { Account, CheckResult, Env, FamilyDef, SharedItemDef } from '../types.ts'
import { disabledLaunchError, isAccountDisabled } from './disabled.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, statOrNull } from './fs-safe.ts'
import { checkItem } from './share-modes.ts'

export interface ExecResult {
  code: number
  stdout: string
  stderr: string
}

export interface DesktopDeps {
  platform: NodeJS.Platform
  appDirs: readonly string[]
  exec(cmd: string, args: readonly string[], env?: Env): Promise<ExecResult>
  wslMount?: string
}

const OPEN = '/usr/bin/open'
const PS = '/bin/ps'
const OSASCRIPT = '/usr/bin/osascript'
const PLUTIL = '/usr/bin/plutil'
const MDFIND = '/usr/bin/mdfind'

function defaultExec(cmd: string, args: readonly string[], env?: Env): Promise<ExecResult> {
  return new Promise((resolve) =>
    execFile(
      cmd,
      [...args],
      { timeout: 15_000, maxBuffer: 16 * 1024 * 1024, ...(env ? { env: env as NodeJS.ProcessEnv } : {}) },
      (err, stdout, stderr) => {
        const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
      },
    ),
  )
}

const overrides = new WeakMap<object, Partial<DesktopDeps>>()

export function bindDesktopDeps(rt: Runtime, deps: Partial<DesktopDeps>): void {
  overrides.set(rt, deps)
}

function isWsl(): boolean {
  if (process.platform !== 'linux') return false
  if (process.env.WSL_DISTRO_NAME) return true
  try {
    return /microsoft/i.test(readFileSync('/proc/sys/kernel/osrelease', 'utf8'))
  } catch {
    return false
  }
}

export function depsFor(rt: Runtime): DesktopDeps {
  const o = overrides.get(rt) ?? {}
  const wslMount = 'platform' in o || 'wslMount' in o ? o.wslMount : isWsl() ? '/mnt' : undefined
  return {
    platform: o.platform ?? process.platform,
    appDirs: o.appDirs ?? ['/Applications', join(rt.paths.home, 'Applications')],
    exec: o.exec ?? defaultExec,
    ...(wslMount ? { wslMount } : {}),
  }
}

export function desktopAppOf(plugins: readonly LoadedPlugin[], familyId: string): DesktopAppDef | undefined {
  const builtin = plugins.some((p) => p.source === 'builtin' && p.families.includes(familyId))
  return builtin ? desktopDef(familyId) : undefined
}

export function appDataDir(home: string, account: Pick<Account, 'family' | 'name'>): string {
  return join(home, 'Library', 'Application Support', 'sideby', account.family, account.name)
}

const plistString = (xml: string, key: string): string | undefined => {
  const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(xml)
  return m?.[1]
}

async function bundleInfo(
  deps: DesktopDeps,
  app: string,
): Promise<{ id?: string | undefined; exe?: string | undefined }> {
  const file = join(app, 'Contents', 'Info.plist')
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return {}
  }
  if (text.startsWith('<?xml') || text.includes('<plist'))
    return { id: plistString(text, 'CFBundleIdentifier'), exe: plistString(text, 'CFBundleExecutable') }
  const read = async (key: string) => {
    const r = await deps.exec(PLUTIL, ['-extract', key, 'raw', '-o', '-', file])
    return r.code === 0 ? r.stdout.trim() || undefined : undefined
  }
  const [id, exe] = await Promise.all([read('CFBundleIdentifier'), read('CFBundleExecutable')])
  return { id, exe }
}

export interface FoundApp {
  path: string
  executable: string
}

export async function findApp(
  def: Pick<DesktopAppDef, 'bundleId' | 'bundleNames'>,
  deps: DesktopDeps,
  opts: { spotlight?: boolean } = {},
): Promise<FoundApp | null> {
  const check = async (path: string): Promise<FoundApp | null> => {
    if (!(await statOrNull(path))?.isDirectory()) return null
    const info = await bundleInfo(deps, path)
    if (info.id !== def.bundleId) return null
    return { path, executable: info.exe || basename(path, '.app') }
  }
  const candidates: string[] = []
  for (const dir of deps.appDirs) for (const name of def.bundleNames) candidates.push(join(dir, name))
  const direct = await Promise.all(candidates.map(check))
  const first = direct.find((found) => found !== null)
  if (first) return first
  if (!opts.spotlight) return null
  const r = await deps.exec(MDFIND, [`kMDItemCFBundleIdentifier == "${def.bundleId}"`])
  if (r.code !== 0) return null
  for (const line of r.stdout.split('\n')) {
    const p = line.trim()
    if (!p.endsWith('.app') || p.includes('/.Trash/')) continue
    const found = await check(p)
    if (found) return found
  }
  return null
}

export interface Proc {
  pid: number
  command: string
}

let inflightProcs: Promise<Proc[] | null> | null = null

async function readProcesses(deps: DesktopDeps): Promise<Proc[] | null> {
  const r = await deps.exec(PS, ['-axo', 'pid=,command='])
  if (r.code !== 0) return null
  const out: Proc[] = []
  for (const line of r.stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (m) out.push({ pid: Number(m[1]), command: m[2]!.trimEnd() })
  }
  return out
}

export function processes(deps: DesktopDeps): Promise<Proc[] | null> {
  if (deps.exec !== defaultExec) return readProcesses(deps)
  // WHY: only a `ps` in flight is shared; a finished listing would be stale.
  if (!inflightProcs) {
    inflightProcs = readProcesses(deps).finally(() => {
      inflightProcs = null
    })
  }
  return inflightProcs
}

export function mainArgs(app: FoundApp, p: Proc): string | null {
  const exe = `/${basename(app.path)}/Contents/MacOS/${app.executable}`
  const at = p.command.indexOf(exe)
  if (at === -1) return null
  const rest = p.command.slice(at + exe.length)
  return rest === '' || rest.startsWith(' ') ? rest : null
}

export function instanceOf(app: FoundApp, appData: string | null, procs: readonly Proc[]): Proc | undefined {
  return procs.find((p) => {
    const args = mainArgs(app, p)
    if (args === null) return false
    if (appData === null) return !args.includes('--user-data-dir=')
    const flag = ` --user-data-dir=${appData}`
    const at = args.indexOf(flag)
    if (at === -1) return false
    const after = args.slice(at + flag.length)
    return after === '' || after.startsWith(' ') || after === '/' || after.startsWith('/ ')
  })
}

// WHY: activation alone puts an app whose windows were all closed in front with nothing on screen; the reopen
// event makes it open one again. Neither needs the Automation permission.
export async function activate(deps: DesktopDeps, pid: number): Promise<boolean> {
  const p = Math.trunc(pid)
  const script = [
    "ObjC.import('AppKit');",
    `const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(${p});`,
    'if (!app.isNil()) {',
    `  const target = $.NSAppleEventDescriptor.descriptorWithProcessIdentifier(${p});`,
    '  const reopen = $.NSAppleEventDescriptor.appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(0x61657674, 0x72617070, target, -1, 0);',
    '  reopen.sendEventWithOptionsTimeoutError(1, 5, null);',
    '}',
    "app.isNil() ? 'missing' : (app.activateWithOptions($.NSApplicationActivateAllWindows | $.NSApplicationActivateIgnoringOtherApps) ? 'ok' : 'refused')",
  ].join(' ')
  const r = await deps.exec(OSASCRIPT, ['-l', 'JavaScript', '-e', script])
  return r.code === 0 && r.stdout.trim() === 'ok'
}

function openEnv(base: Env, family: FamilyDef, def: DesktopAppDef): Env {
  return cleanEnv(base, [
    ...family.hijackVars,
    ...(family.selectVar ? [family.selectVar] : []),
    ...def.clearVars,
  ])
}

export function cleanEnv(base: Env, clear: readonly string[]): Env {
  const env: Env = { ...base }
  for (const v of clear) delete env[v]
  for (const k of Object.keys(env)) if (k.startsWith('SIDEBY_') || isSessionVar(k)) delete env[k]
  return env
}

// WHY: named one by one, so a user setting such as `CLAUDE_CODE_USE_BEDROCK` still reaches the app.
const SESSION_PREFIXES = ['CODEX_COMPANION_', 'CODEX_SANDBOX']
const SESSION_VARS = new Set([
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_PID',
  'CLAUDE_PLUGIN_DATA',
  'CLAUDECODE',
  'CODEX_THREAD_ID',
])
function isSessionVar(k: string): boolean {
  return SESSION_VARS.has(k) || SESSION_PREFIXES.some((p) => k.startsWith(p))
}

export interface DesktopOpenResult {
  ref: string
  family: string
  app: string
  appPath: string
  action: 'started' | 'focused' | 'already-running'
  appData?: string
  createdAppData: boolean
  linked: string[]
  command?: string[]
  notices: string[]
}

function joinNames(ids: readonly string[]): string {
  return ids.length < 2 ? ids.join('') : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`
}

function profileHint(familyId: string): string {
  const p = profileAppFor(familyId)
  return p ? `; for ${p.title}, which signs in on its own, use \`sideby desktop ${p.id}:<name>\`` : ''
}

export function notMac(platform: string): UserError {
  return new UserError(
    `opening a desktop app per account works on macOS only for now (this is ${platform}); use \`sideby run <account>\` for the terminal`,
    { code: 'not-macos' },
  )
}

export function notInstalled(def: Pick<DesktopAppDef, 'title' | 'installUrl'>, deps: DesktopDeps): UserError {
  return new UserError(
    `${def.title} is not installed (looked in ${deps.appDirs.join(' and ')}); install it from ${def.installUrl}, then try again`,
    { code: 'app-not-installed' },
  )
}

export async function openDesktopApp(rt: Runtime, ref: string): Promise<DesktopOpenResult> {
  const deps = depsFor(rt)
  const account = await rt.resolve(ref)
  if (isAccountDisabled(account, rt.disabled())) throw disabledLaunchError(account, rt.disabled())
  const family = rt.families.get(account.family)
  const def = family ? desktopAppOf(rt.plugins, account.family) : undefined
  if (!family || !def) {
    const have = [...rt.families.keys()].filter((id) => desktopAppOf(rt.plugins, id))
    throw new UserError(
      `${account.ref}: ${family?.title ?? account.family} has no desktop app sideby can open${have.length ? ` (only ${joinNames(have)} accounts do)` : ''}; use \`sideby run ${account.ref}\`${profileHint(account.family)}`,
      { code: 'no-desktop-app' },
    )
  }
  if (account.kind === 'api')
    throw new UserError(
      `${account.ref} is an API account; ${def.title} signs in with a subscription only, so open it for a subscription account, or use \`sideby run ${account.ref}\``,
      { code: 'api-account' },
    )
  if (deps.platform !== 'darwin') throw notMac(deps.platform)
  const app = await findApp(def, deps, { spotlight: true })
  if (!app) throw notInstalled(def, deps)

  const home = rt.paths.home
  const appData = account.isMain ? null : appDataDir(home, account)
  const listed = await processes(deps)
  const procs = listed ?? []
  const base = {
    ref: account.ref,
    family: account.family,
    app: def.title,
    appPath: app.path,
    ...(appData ? { appData } : {}),
    createdAppData: false,
    linked: [] as string[],
    notices: [] as string[],
  }

  const running = instanceOf(app, appData, procs)
  if (running) {
    const focused = await activate(deps, running.pid)
    return {
      ...base,
      action: focused ? 'focused' : 'already-running',
      notices: focused
        ? []
        : [
            `${def.title} is already open for ${account.ref}; switch to it from the Dock (sideby does not start a second one)`,
          ],
    }
  }

  let created = false
  let fresh = false
  const linked: string[] = []
  if (appData) {
    const st = await lstatOrNull(appData)
    if (st && !st.isDirectory())
      throw new UserError(
        `${appData} is not a folder; move it away, then try again (sideby keeps ${def.title}'s data for ${account.ref} there)`,
        { code: 'app-data-invalid' },
      )
    if (!st) {
      await mkdir(appData, { recursive: true, mode: 0o700 })
      await chmod(appData, 0o700)
      created = true
    }
    const shared = new Set(def.sharedFiles.map((f) => f.path))
    fresh = created || (await readdir(appData)).every((e) => shared.has(e))
    if (fresh)
      for (const f of def.sharedFiles) {
        const target = join(appData, f.path)
        const main = join(home, f.mainPath)
        if ((await lstatOrNull(target)) || !(await statOrNull(main))?.isFile()) continue
        await symlink(main, target)
        linked.push(f.path)
      }
  }

  const notices: string[] = []
  if (!account.isMain && def.signInInApp && fresh) {
    const others = procs.some((p) => mainArgs(app, p) !== null)
    notices.push(
      others
        ? `First time for ${account.ref}: sign in inside ${def.title} with the account you use for ${account.ref}, not one it suggests from another window. Close the other ${def.title} windows while you sign in, because the browser may send the sign-in back to one of them`
        : `First time for ${account.ref}: sign in inside ${def.title} with the account you use for ${account.ref}, not one it suggests from another window`,
    )
  }
  if (!def.signInInApp) {
    const login = await Promise.resolve()
      .then(() => family.loginState?.(account))
      .catch(() => undefined)
    if (login === 'logged-out')
      notices.push(
        `${account.ref} is not signed in yet; run \`sideby login ${account.ref}\` first. If ${def.title} offers "Welcome back" with your main account's email, do not pick it: that signs this account in as the main one. Choose to use another account`,
      )
  }

  // WHY: without `-n`, `open` brings any running instance forward, often another Account's. When the
  // processes could not be listed, `-n` might start a second Main instance.
  const mainArgsList = listed ? ['-n', '-a', app.path] : ['-a', app.path]
  const args = appData ? def.openArgs(app.path, account.dir, appData) : mainArgsList
  const r = await deps.exec(OPEN, args, openEnv(rt.env, family, def))
  if (r.code !== 0)
    throw new UserError(
      `could not open ${def.title} for ${account.ref}: ${r.stderr.trim() || `open exited with ${r.code}`}; try opening ${app.path} once by hand, then try again`,
      { code: 'open-failed' },
    )
  return { ...base, action: 'started', createdAppData: created, linked, command: [OPEN, ...args], notices }
}

export interface DesktopAppStatus {
  app: string
  installed: boolean
  running: boolean
}

export async function desktopStatuses(
  rt: Runtime,
  accounts: readonly Account[],
): Promise<Map<string, DesktopAppStatus>> {
  const out = new Map<string, DesktopAppStatus>()
  const deps = depsFor(rt)
  if (deps.platform !== 'darwin') return out
  try {
    const eligible = accounts.filter((a) => a.kind !== 'api' && desktopAppOf(rt.plugins, a.family))
    if (!eligible.length) return out
    const familyIds = [...new Set(eligible.map((a) => a.family))]
    const foundApps = await Promise.all(familyIds.map((id) => findApp(desktopDef(id)!, deps)))
    const apps = new Map<string, FoundApp | null>(familyIds.map((id, i) => [id, foundApps[i] ?? null]))
    const procs = [...apps.values()].some(Boolean) ? ((await processes(deps)) ?? []) : []
    for (const a of eligible) {
      const app = apps.get(a.family) ?? null
      out.set(a.ref, {
        app: desktopDef(a.family)!.title,
        installed: app !== null,
        running: app
          ? Boolean(instanceOf(app, a.isMain ? null : appDataDir(rt.paths.home, a), procs))
          : false,
      })
    }
  } catch {}
  return out
}

export async function desktopAppRuns(rt: Runtime, account: Account): Promise<boolean> {
  const deps = depsFor(rt)
  if (deps.platform !== 'darwin' || !desktopAppOf(rt.plugins, account.family)) return false
  const app = await findApp(desktopDef(account.family)!, deps, { spotlight: true })
  const procs = await processes(deps)
  if (!procs) throw new Error('the running programs could not be listed')
  if (app && instanceOf(app, account.isMain ? null : appDataDir(rt.paths.home, account), procs)) return true
  // WHY: another copy of the app may run, or one sideby cannot find; its App Data on a command line tells.
  const flag = `--user-data-dir=${appDataDir(rt.paths.home, account)}`
  return !account.isMain && procs.some((p) => `${p.command} `.replaceAll('/ ', ' ').includes(`${flag} `))
}

export async function withDesktopApps<T extends { ref: string }>(
  rt: Runtime,
  accounts: readonly Account[],
  statuses: Promise<readonly T[]>,
): Promise<(T & { desktopApp?: DesktopAppStatus })[]> {
  const [list, desktop] = await Promise.all([statuses, desktopStatuses(rt, accounts)])
  return list.map((s) => {
    const d = desktop.get(s.ref)
    return d ? { ...s, desktopApp: d } : s
  })
}

export async function checkAppData(
  plugins: readonly LoadedPlugin[],
  home: string,
  account: Account,
  force = false,
): Promise<CheckResult[]> {
  if (account.isMain || account.kind === 'api') return []
  const def = desktopAppOf(plugins, account.family)
  if (!def?.sharedFiles.length) return []
  const dir = appDataDir(home, account)
  if (!(await lstatOrNull(dir))?.isDirectory()) return []
  const perFile = await Promise.all(
    def.sharedFiles.map(async (f) => {
      const item: SharedItemDef = { path: f.path, mode: 'link' }
      const mainPath = join(home, f.mainPath)
      const p = join(dir, item.path)
      const ctx = { account, item, mainPath, accountPath: p, accountDir: dir, force }
      let res = await checkItem(ctx)
      // WHY: the app replaces the link with its own file whenever it saves, so a new link would not last.
      const own = res.results.some((r) => r.code === 'link.real-file')
      if (own && f.key)
        res = await checkItem({
          ...ctx,
          item: { path: f.path, mode: 'json-key', key: f.key, mergeEntries: true },
        })
      const findings: CheckResult[] = []
      for (const r of res.results) {
        if (r.level === 'ok') continue
        const mine: Partial<CheckResult> =
          r.code === 'link.real-file'
            ? {
                level: 'warn',
                message: `${item.path} is ${def.title}'s own copy for this account, not a link to the main account's`,
                hint: `${def.title} made it itself; that is fine. To share the main account's instead, quit that window, then: mv "${p}" "${p}.local" && ln -s "${mainPath}" "${p}"`,
              }
            : {}
        findings.push({
          ...r,
          ...mine,
          item: `app-data/${r.item.startsWith(item.path) ? r.item : item.path}`,
          message: `${def.title} data: ${mine.message ?? r.message}`,
        })
      }
      return findings
    }),
  )
  return perFile.flat()
}
