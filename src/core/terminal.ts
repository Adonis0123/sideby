import { constants, realpathSync } from 'node:fs'
import { access, readdir, realpath, stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Env } from '../types.ts'
import type { DesktopDeps } from './desktop-app.ts'
import { singleQuote } from './leaf-util.ts'
import { askWindowsDirs, type WindowsExec } from './windows-dirs.ts'

export type TerminalId =
  | 'terminal'
  | 'iterm2'
  | 'ghostty'
  | 'orca'
  | 'wezterm'
  | 'kitty'
  | 'alacritty'
  | 'windows-terminal'
  | 'custom'

export interface TerminalDef {
  id: TerminalId
  name: string
  bundleId: string | null
  app: string | null
  termPrograms: readonly string[]
  marker?: string
  binary?: string
}

/** Supported terminals: macOS apps, and Windows Terminal on WSL; custom templates have no app bundle or environment marker. */
export const TERMINALS: readonly TerminalDef[] = [
  {
    id: 'terminal',
    name: 'Terminal',
    bundleId: 'com.apple.Terminal',
    app: 'Terminal.app',
    termPrograms: ['Apple_Terminal'],
  },
  {
    id: 'iterm2',
    name: 'iTerm2',
    bundleId: 'com.googlecode.iterm2',
    app: 'iTerm.app',
    termPrograms: ['iTerm.app'],
  },
  {
    id: 'ghostty',
    name: 'Ghostty',
    bundleId: 'com.mitchellh.ghostty',
    app: 'Ghostty.app',
    termPrograms: ['ghostty'],
  },
  {
    id: 'orca',
    name: 'Orca',
    bundleId: 'com.stablyai.orca',
    app: 'Orca.app',
    termPrograms: ['Orca'],
    binary: 'orca',
  },
  {
    id: 'wezterm',
    name: 'WezTerm',
    bundleId: 'com.github.wez.wezterm',
    app: 'WezTerm.app',
    termPrograms: ['WezTerm'],
    binary: 'wezterm',
  },
  {
    id: 'kitty',
    name: 'kitty',
    bundleId: 'net.kovidgoyal.kitty',
    app: 'kitty.app',
    termPrograms: [],
    marker: 'KITTY_WINDOW_ID',
    binary: 'kitty',
  },
  {
    id: 'alacritty',
    name: 'Alacritty',
    bundleId: 'org.alacritty',
    app: 'Alacritty.app',
    termPrograms: [],
    marker: 'ALACRITTY_WINDOW_ID',
  },
  {
    id: 'windows-terminal',
    name: 'Windows Terminal',
    bundleId: null,
    app: null,
    termPrograms: [],
    marker: 'WT_SESSION',
    binary: 'wt.exe',
  },
  { id: 'custom', name: 'Custom', bundleId: null, app: null, termPrograms: [] },
]

export interface InstalledTerminal {
  id: TerminalId
  appPath?: string
  executable?: string
}

export interface TerminalDeps {
  home: string
  env: Env
  platform?: NodeJS.Platform
  appDirs?: readonly string[]
  fs?: { stat: typeof stat; access: typeof access; readdir?: typeof readdir }
  /** On WSL, where Windows drives are mounted (normally `/mnt`); undefined elsewhere. */
  wslMount?: string
  /** On WSL, runs `cmd.exe` to name the current Windows user's folders (core/windows-dirs.ts). */
  exec?: WindowsExec
}

const isExecutable = async (fs: NonNullable<TerminalDeps['fs']>, path: string) =>
  (await fs.stat(path).then(
    (s) => s.isFile(),
    () => false,
  )) &&
  (await fs.access(path, constants.X_OK).then(
    () => true,
    () => false,
  ))

/**
 * The Windows terminals sideby can open from WSL: Windows Terminal (`wt.exe`) and Orca's Windows CLI (`orca.exe`), each
 * on PATH or else in the current Windows user's `%LOCALAPPDATA%` (a background service's PATH has no Windows folders).
 * When cmd.exe cannot name that user, a terminal only one user under `C:\Users` has is used; several are not guessed
 * between.
 */
async function wslTerminals(deps: TerminalDeps, mount: string): Promise<InstalledTerminal[]> {
  const fs = { stat, access, readdir, ...deps.fs }
  const local = deps.exec ? (await askWindowsDirs(deps.exec, mount))?.localAppData?.unix : undefined
  const users = join(mount, 'c', 'Users')
  const names = local ? [] : await fs.readdir(users).catch(() => [] as string[])
  const find = async (exe: string, inLocal: readonly string[]) => {
    for (const dir of (deps.env.PATH ?? '').split(':').filter(Boolean)) {
      const path = join(dir, exe)
      if (await isExecutable(fs, path)) return path
    }
    if (local) {
      const path = join(local, ...inLocal, exe)
      return (await isExecutable(fs, path)) ? path : undefined
    }
    const hits: string[] = []
    for (const user of names) {
      const path = join(users, user, 'AppData', 'Local', ...inLocal, exe)
      if (await isExecutable(fs, path)) hits.push(path)
    }
    return hits.length === 1 ? hits[0] : undefined
  }
  const found: InstalledTerminal[] = []
  const wt = await find('wt.exe', ['Microsoft', 'WindowsApps'])
  if (wt) found.push({ id: 'windows-terminal', executable: wt })
  const wslOrca = join(deps.home, '.orca', 'cli', 'bin', 'orca')
  const orca =
    ((await isExecutable(fs, wslOrca)) ? wslOrca : undefined) ??
    (await find('orca.exe', ['Programs', 'orca', 'resources', 'bin']))
  if (orca) found.push({ id: 'orca', executable: orca })
  return found
}

/** Finds bundles and command line launchers without opening apps or reading user files. */
export async function installedTerminals(deps: TerminalDeps): Promise<InstalledTerminal[]> {
  const platform = deps.platform ?? process.platform
  if (platform === 'linux' && deps.wslMount) return wslTerminals(deps, deps.wslMount)
  if (platform !== 'darwin') return []
  const fs = deps.fs ?? { stat, access }
  const dirs = deps.appDirs ?? [
    '/Applications',
    join(deps.home, 'Applications'),
    '/System/Applications/Utilities',
    '/Applications/Utilities',
  ]
  const found: InstalledTerminal[] = []
  for (const terminal of TERMINALS) {
    if (!terminal.app) continue
    let appPath: string | undefined
    for (const dir of dirs) {
      const path = join(dir, terminal.app)
      if (
        await fs.stat(path).then(
          (s) => s.isDirectory(),
          () => false,
        )
      ) {
        appPath = path
        break
      }
    }
    let executable: string | undefined
    if (terminal.binary) {
      for (const dir of (deps.env.PATH ?? '').split(':').filter(Boolean)) {
        const path = join(dir, terminal.binary)
        if (await isExecutable(fs, path)) {
          executable = path
          break
        }
      }
      if (!executable && appPath)
        executable = join(
          appPath,
          terminal.id === 'orca' ? 'Contents/Resources/bin' : 'Contents/MacOS',
          terminal.binary,
        )
    }
    if (appPath || (terminal.id === 'orca' && executable))
      found.push({ id: terminal.id, ...(appPath ? { appPath } : {}), ...(executable ? { executable } : {}) })
  }
  return found
}

/** Chooses an installed preference, then the launching environment, then macOS Terminal (Windows Terminal on WSL). */
export function guessTerminal(opts: {
  preferred?: string
  env: Env
  installed: readonly InstalledTerminal[]
}): { id: TerminalId; source: 'config' | 'env' | 'default' } {
  const has = (id: string) => opts.installed.some((t) => t.id === id)
  if (opts.preferred && has(opts.preferred)) return { id: opts.preferred as TerminalId, source: 'config' }
  const match = TERMINALS.find(
    (t) =>
      has(t.id) &&
      (t.termPrograms.includes(opts.env.TERM_PROGRAM ?? '') || Boolean(t.marker && opts.env[t.marker])),
  )
  if (match) return { id: match.id, source: 'env' }
  return { id: has('windows-terminal') ? 'windows-terminal' : 'terminal', source: 'default' }
}

/** What the terminal runs: this Node and this sideby's CLI entry, so neither PATH nor the login shell matters. */
export interface AskLauncher {
  node: string
  entry: string
}

/** This process's Node and the real path of the CLI entry next to this module (`main.ts` from source, `main.js` from dist). */
export function askLauncher(): AskLauncher {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const entry = fileURLToPath(new URL(`../cli/main.${ext}`, import.meta.url))
  let real = entry
  try {
    real = realpathSync(entry)
  } catch {
    // Keep the unresolved path; the terminal reports it if it is missing.
  }
  return { node: process.execPath, entry: real }
}

// A path the terminal's shell reads exactly: absolute, and no control character, newline or backslash
// (fish treats a backslash inside single quotes as an escape).
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}
export const safePath = (path: string) =>
  path.startsWith('/') && !path.includes('\\') && !hasControlChar(path)

/** Why the terminal cannot run this launcher, or null when it can. */
export function launcherProblem(
  launcher: AskLauncher,
  stateDir?: string,
): { ok: false; reason: 'npx-cache' | 'unsafe-path'; detail: string } | null {
  if (
    !safePath(launcher.node) ||
    !safePath(launcher.entry) ||
    (stateDir !== undefined && !safePath(stateDir))
  )
    return {
      ok: false,
      reason: 'unsafe-path',
      detail:
        'sideby, Node or its state folder is in a folder whose name a terminal cannot run safely; install sideby with `npm i -g sideby`, or paste the task command into your terminal.',
    }
  if (launcher.entry.includes('/_npx/'))
    return {
      ok: false,
      reason: 'npx-cache',
      detail:
        'sideby runs from the npx cache, which can disappear; install it with `npm i -g sideby` and try again, or paste the task command into your terminal now.',
    }
  return null
}

/**
 * Builds the only shell command accepted by the AI Task terminal launcher: the quoted Node and CLI entry, or
 * `sideby` by name when `launcher` is null (a command for the user to paste where sideby is on PATH). It carries the
 * state folder the task was written to, so a terminal whose environment differs from the Panel's still finds it.
 */
export function askRunCommand(
  taskId: string,
  stateDir: string,
  launcher: AskLauncher | null = askLauncher(),
): string {
  if (!/^[a-f0-9]{16}$/.test(taskId)) throw new Error('Invalid task id; create the AI task again.')
  if (!launcher)
    // Pasted by hand: a state folder a shell cannot take safely is left out, and `ask --run` uses the environment's.
    return `sideby ask --run '${taskId}'${safePath(stateDir) ? ` --state-dir ${quote(stateDir)}` : ''}`
  if (!safePath(launcher.node) || !safePath(launcher.entry) || !safePath(stateDir))
    throw new Error('Unsafe sideby path; install sideby with `npm i -g sideby` and try again.')
  return `${quote(launcher.node)} ${quote(launcher.entry)} ask --run '${taskId}' --state-dir ${quote(stateDir)}`
}

const NO_ORCA_WORKSPACE = 'Orca has no workspace open for this folder; open it in Orca first, then try again.'

export interface TerminalLaunchOptions {
  cwd: string
  command: string
  custom?: string
  appPath?: string
  executable?: string
  /** Windows Terminal: the WSL distribution the tab returns to; the default distribution when absent. */
  wslDistro?: string
  /** Windows Terminal: the user's login shell; zsh and bash run the task interactively, so their rc files apply. */
  shell?: string
  /** Orca's worktree selector (`active` when absent); from WSL also a paired environment and whether to pass --shell wsl.exe. */
  orcaWorktree?: string
  orcaEnvironment?: string
  orcaWslShell?: boolean
  /** ADR-0153: fail when Orca has no workspace for `cwd`, instead of opening in the one used last. */
  orcaExact?: boolean
  /** ADR-0153: with `orcaExact`, `cwd` is a folder workspace of its own, which a worktree that holds it is not. */
  orcaFolder?: boolean
  signal?: AbortSignal
}

export interface TerminalCommand {
  file: string
  args: string[]
}

export const quote = singleQuote
// AppleScript string literals know only \\ and \" as escapes; a control character is refused, not encoded.
function appleString(value: string): string {
  if (hasControlChar(value)) throw new Error('Invalid task command; create the AI task again.')
  return `"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`
}

// The quoted launcher and state paths, as askRunCommand writes them: single-quoted runs joined by \' (an escaped quote).
const QUOTED = String.raw`(?:'[^'\\\x00-\x1f\x7f]*'|\\')+`
const TASK_COMMAND = new RegExp(`^${QUOTED} ${QUOTED} ask --run '[a-f0-9]{16}' --state-dir ${QUOTED}$`)

/** For `sh -c`: when the command fails, the window waits for Return instead of closing on its error. */
function holdOnFailure(command: string): string {
  return `${command} || { echo; echo "sideby: press Return to close"; read _; }`
}

// Tokenize before substitution: paths and commands remain one argument, even with quotes or newlines.
function customArgs(template: string): string[] {
  const args: string[] = []
  let word = '',
    quoted = '',
    started = false
  for (let i = 0; i < template.length; i++) {
    const c = template[i]!
    if (c === '\\' && quoted !== "'") {
      if (++i === template.length) throw new Error('Incomplete escape; fix the custom terminal template.')
      word += template[i]
      started = true
    } else if (quoted) {
      if (c === quoted) quoted = ''
      else word += c
    } else if (c === '"' || c === "'") {
      quoted = c
      started = true
    } else if (/\s/.test(c)) {
      if (started) {
        args.push(word)
        word = ''
        started = false
      }
    } else {
      word += c
      started = true
    }
  }
  if (quoted) throw new Error('Unclosed quote; fix the custom terminal template.')
  if (started) args.push(word)
  return args
}

/**
 * Splits a custom terminal template into argv, throwing unless it names a program first and has both `{cmd}` and
 * `{cwd}` in its arguments.
 */
export function validateCustomTemplate(template: string): [string, ...string[]] {
  const args = customArgs(template)
  const file = args[0]
  const rest = args.slice(1)
  if (
    !file ||
    file.includes('{') ||
    !rest.some((a) => a.includes('{cmd}')) ||
    !rest.some((a) => a.includes('{cwd}')) ||
    template.includes('\0')
  )
    throw new Error(
      "Set a custom terminal executable and both {cmd} and {cwd} placeholders, such as `sideby terminal --custom 'my-term --cwd {cwd} -e {cmd}'`.",
    )
  return [file, ...rest]
}

/** Builds argv only. The caller supplies discovered bundle/binary paths when available. */
export function launchArgs(id: TerminalId, opts: TerminalLaunchOptions): TerminalCommand {
  if (!TASK_COMMAND.test(opts.command)) throw new Error('Invalid task command; create the AI task again.')
  if (opts.cwd.includes('\0')) throw new Error('Invalid working directory; choose another folder.')
  // `ask --run` changes to the task's directory itself, so cwd goes only where a terminal takes it as an argument.
  const { cwd, command } = opts
  const held = holdOnFailure(command)
  switch (id) {
    case 'terminal':
      return {
        file: '/usr/bin/osascript',
        args: [
          '-e',
          `tell application id "com.apple.Terminal"
if not running then launch
do script ${appleString(command)}
activate
end tell`,
        ],
      }
    case 'iterm2':
      return {
        file: '/usr/bin/osascript',
        args: [
          '-e',
          // Always a new window of its own: "current window" can be iTerm2's updater or settings window, and a
          // just-started iTerm2 may open no window at all.
          `tell application id "com.googlecode.iterm2"
activate
set taskWindow to (create window with default profile)
tell current session of taskWindow to write text ${appleString(command)}
end tell`,
        ],
      }
    // Use the CLI for both running and stopped Ghostty; AppleScript new window needs newer versions.
    case 'ghostty':
      return {
        file: '/usr/bin/open',
        args: [
          '-na',
          opts.appPath ?? 'Ghostty',
          '--args',
          `--working-directory=${cwd}`,
          '-e',
          '/bin/sh',
          '-lc',
          held,
        ],
      }
    case 'orca':
      return {
        file: opts.executable ?? 'orca',
        args: [
          'terminal',
          'create',
          ...(opts.orcaEnvironment ? ['--environment', opts.orcaEnvironment] : []),
          '--worktree',
          opts.orcaWorktree ?? 'active',
          ...(opts.wslDistro && opts.orcaWorktree && opts.orcaWslShell !== false
            ? ['--shell', 'wsl.exe']
            : []),
          '--command',
          command,
          '--title',
          'sideby',
          '--focus',
          '--json',
        ],
      }
    case 'wezterm':
      return {
        file: opts.executable ?? join(opts.appPath ?? '/Applications/WezTerm.app', 'Contents/MacOS/wezterm'),
        args: ['start', '--cwd', cwd, '--', '/bin/sh', '-lc', held],
      }
    case 'kitty':
      return {
        file: opts.executable ?? join(opts.appPath ?? '/Applications/kitty.app', 'Contents/MacOS/kitty'),
        args: ['--single-instance', '--directory', cwd, '/bin/sh', '-lc', held],
      }
    case 'alacritty':
      return {
        file: '/usr/bin/open',
        args: [
          '-na',
          opts.appPath ?? 'Alacritty',
          '--args',
          '--working-directory',
          cwd,
          '-e',
          '/bin/sh',
          '-lc',
          held,
        ],
      }
    // wt.exe splits its command line at `;`, and a `"` would be unquoted again on the way through wsl.exe; refuse
    // both rather than guess at three layers of quoting. The hold therefore uses `&&` instead of `;`.
    case 'windows-terminal': {
      if (/[;"]/.test(command) || /[;"]/.test(cwd))
        throw new Error(
          'The task folder or command has ; or " in it; paste the task command into your terminal.',
        )
      const tabHeld = `${command} || (echo && echo sideby: press Return to close && read _)`
      // Like Terminal.app, run it in the user's own interactive shell: on WSL, version managers such as nvm put
      // sideby on PATH only in ~/.zshrc or ~/.bashrc, and the Host runs `sideby` by name for Auto Handoff.
      const shell = opts.shell && /\/(zsh|bash)$/.test(opts.shell) ? [opts.shell, '-lic'] : ['/bin/sh', '-lc']
      return {
        file: opts.executable ?? 'wt.exe',
        args: [
          '-w',
          '0',
          'new-tab',
          '--title',
          'sideby',
          'wsl.exe',
          ...(opts.wslDistro ? ['-d', opts.wslDistro] : []),
          '--cd',
          cwd,
          '-e',
          ...shell,
          tabHeld,
        ],
      }
    }
    case 'custom': {
      const [file, ...args] = validateCustomTemplate(opts.custom ?? '')
      return {
        file,
        args: args.map((a) => a.replace(/\{(cmd|cwd)\}/g, (_, key) => (key === 'cmd' ? command : cwd))),
      }
    }
    default:
      throw new Error('Unknown terminal; choose an installed terminal in Settings.')
  }
}

export type TerminalOpenResult =
  | { ok: true; orcaTerminal?: string }
  | { ok: false; reason: 'unsupported-platform' }
  | {
      ok: false
      reason: 'not-installed' | 'automation-denied' | 'failed' | 'npx-cache' | 'unsafe-path'
      detail: string
    }

/** Opens through the injected Desktop exec boundary, returning safe, actionable failures only. */
export async function openTerminal(
  id: TerminalId,
  opts: TerminalLaunchOptions & { platform?: NodeJS.Platform; installed: readonly InstalledTerminal[] },
  exec: DesktopDeps['exec'],
): Promise<TerminalOpenResult> {
  const platform = opts.platform ?? process.platform
  const opensHere =
    platform === 'darwin' ||
    (platform === 'linux' && (id === 'windows-terminal' || id === 'orca' || id === 'custom'))
  if (!opensHere) return { ok: false, reason: 'unsupported-platform' }
  const installed = opts.installed.find((t) => t.id === id)
  if (!installed && id !== 'custom')
    return {
      ok: false,
      reason: 'not-installed',
      detail:
        'Install this terminal or choose another in Settings; paste the task command into your terminal.',
    }
  if (platform === 'linux' && id === 'orca') {
    const resolved = await resolveOrcaWslWorktree(installed?.executable ?? 'orca.exe', exec, {
      wslDistro: opts.wslDistro,
      cwd: opts.cwd,
      preferCwd: true,
      ...(opts.orcaExact ? { exact: true } : {}),
      ...(opts.orcaExact && opts.orcaFolder ? { folder: true } : {}),
    })
    if (!resolved && opts.orcaExact) return { ok: false, reason: 'failed', detail: NO_ORCA_WORKSPACE }
    if (!resolved)
      return {
        ok: false,
        reason: 'failed',
        detail:
          'Orca has no project open from this WSL distribution; open one in Orca, or choose another terminal in Settings.',
      }
    opts = {
      ...opts,
      orcaWorktree: resolved.selector,
      ...(resolved.environment ? { orcaEnvironment: resolved.environment } : {}),
      orcaWslShell: !resolved.posix,
    }
  }
  try {
    let launch = launchArgs(id, { ...opts, ...installed })
    if (opts.signal?.aborted)
      return { ok: false, reason: 'failed', detail: 'Cancelled before anything opened; try again.' }
    let result = await exec(launch.file, launch.args)
    // WHY: when invoked from a background daemon (cwd outside any Orca workspace), `--worktree active` fails with
    // `selector_not_found`; retry once against the most recently active non-archived macOS worktree.
    const gone = result.code !== 0 && /selector_not_found/.test(`${result.stdout}${result.stderr}`)
    if (gone && opts.orcaExact) return { ok: false, reason: 'failed', detail: NO_ORCA_WORKSPACE }
    if (
      result.code !== 0 &&
      id === 'orca' &&
      platform === 'darwin' &&
      !opts.orcaExact &&
      (!opts.orcaWorktree || gone)
    ) {
      const fallbackWt = await orcaMacWorktree(installed?.executable ?? 'orca', exec)
      if (fallbackWt) {
        if (opts.signal?.aborted)
          return { ok: false, reason: 'failed', detail: 'Cancelled before anything opened; try again.' }
        launch = launchArgs(id, { ...opts, ...installed, orcaWorktree: fallbackWt })
        result = await exec(launch.file, launch.args)
      }
    }
    if (result.code === 0) {
      // `orca terminal create --focus` only switches tabs inside Orca; bring its window to the front too.
      const bundleId =
        platform === 'darwin' && id === 'orca' ? TERMINALS.find((t) => t.id === 'orca')?.bundleId : null
      if (bundleId) await exec('/usr/bin/open', ['-b', bundleId]).catch(() => undefined)
      const handle = id === 'orca' ? createdOrcaTerminal(result.stdout) : undefined
      // WHY: `--focus` does not say whether Orca left the worktree on screen; `terminal switch` goes there (ADR-0116).
      if (handle && platform === 'darwin')
        await exec(launch.file, ['terminal', 'switch', '--terminal', handle, '--json']).catch(() => undefined)
      return { ok: true, ...(handle ? { orcaTerminal: handle } : {}) }
    }
    if (
      launch.file === '/usr/bin/osascript' &&
      (result.code === -1743 || /-1743|Not authorized to send Apple events/i.test(result.stderr))
    )
      return {
        ok: false,
        reason: 'automation-denied',
        detail:
          'Allow Automation in System Settings > Privacy & Security > Automation, then try again; or paste the task command into your terminal.',
      }
  } catch {
    // Never expose process output or thrown messages: they may contain private data.
  }
  return {
    ok: false,
    reason: 'failed',
    detail: 'Could not open the terminal; check its settings or paste the task command into your terminal.',
  }
}

/**
 * The WSL distribution this runs in: `WSL_DISTRO_NAME`, which a background service lacks, else the name in
 * `wslpath -w /` (`\\wsl.localhost\Ubuntu\`). Undefined when neither says.
 */
export async function wslDistro(env: Env, exec: DesktopDeps['exec']): Promise<string | undefined> {
  if (env.WSL_DISTRO_NAME) return env.WSL_DISTRO_NAME
  try {
    const r = await exec('wslpath', ['-w', '/'])
    return r.code === 0 ? /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)/.exec(r.stdout.trim())?.[1] : undefined
  } catch {
    return undefined
  }
}

/** The handle in the answer of `orca terminal create --json`. */
function createdOrcaTerminal(stdout: string): string | undefined {
  try {
    const handle = JSON.parse(stdout)?.result?.terminal?.handle
    return typeof handle === 'string' && handle ? handle : undefined
  } catch {
    return undefined
  }
}

/**
 * Orca's Windows CLI resolves `--worktree active` from its current folder only, so from WSL sideby picks the worktree
 * of this distribution (`\\wsl.localhost\<distribution>\…`) that Orca used last. Undefined when there is none.
 */
async function orcaMacWorktree(orca: string, exec: DesktopDeps['exec']): Promise<string | undefined> {
  try {
    const r = await exec(orca, ['worktree', 'list', '--json'])
    if (r.code !== 0) return undefined
    const list = (JSON.parse(r.stdout)?.result?.worktrees ?? []) as {
      id?: unknown
      path?: unknown
      lastActivityAt?: unknown
      isArchived?: unknown
    }[]
    let best: { id: string; at: number } | undefined
    for (const w of list) {
      if (w.isArchived === true || typeof w.id !== 'string' || typeof w.path !== 'string') continue
      if (!w.path.startsWith('/')) continue
      const at = typeof w.lastActivityAt === 'number' ? w.lastActivityAt : 0
      if (!best || at > best.at) best = { id: w.id, at }
    }
    return best && `id:${best.id}`
  } catch {
    return undefined
  }
}

export interface ResolvedOrcaWslWorktree {
  selector: string
  environment?: string
  fallback: boolean
  posix: boolean
  path?: string
}

interface RawOrcaWorktree {
  id: string
  path: string
  displayName?: string
  hostId?: string
  lastActivityAt: number
}

interface ParsedWorktreeList {
  worktrees: RawOrcaWorktree[]
  omittedHostSelectors: { hostId?: unknown; selector?: unknown }[]
}

function normPosixPath(p: string): string {
  const r = resolve(p)
  return r.length > 1 ? r.replace(/\/+$/, '') : r
}

async function safePosixRealPath(p: string): Promise<string> {
  return normPosixPath(await realpath(p).catch(() => p))
}

export function parseOrcaWorktreeList(stdout: string): ParsedWorktreeList | null {
  try {
    const parsed = JSON.parse(stdout) as {
      ok?: unknown
      result?: {
        worktrees?: unknown
        hostScope?: { omittedHostSelectors?: unknown }
      }
    }
    if (parsed?.ok !== true || !Array.isArray(parsed.result?.worktrees)) return null
    const worktrees: RawOrcaWorktree[] = []
    for (const w of parsed.result.worktrees) {
      if (!w || typeof w !== 'object') continue
      const o = w as {
        id?: unknown
        path?: unknown
        displayName?: unknown
        hostId?: unknown
        lastActivityAt?: unknown
        isArchived?: unknown
      }
      if (o.isArchived === true || typeof o.id !== 'string' || !o.id || typeof o.path !== 'string' || !o.path)
        continue
      const displayName =
        typeof o.displayName === 'string' && o.displayName.trim() ? o.displayName.trim() : undefined
      worktrees.push({
        id: o.id,
        path: o.path,
        ...(displayName ? { displayName } : {}),
        ...(typeof o.hostId === 'string' ? { hostId: o.hostId } : {}),
        lastActivityAt: typeof o.lastActivityAt === 'number' ? o.lastActivityAt : 0,
      })
    }
    const rawOmitted = parsed.result.hostScope?.omittedHostSelectors
    const omittedHostSelectors = Array.isArray(rawOmitted)
      ? (rawOmitted.filter((x) => x && typeof x === 'object') as { hostId?: unknown; selector?: unknown }[])
      : []
    return { worktrees, omittedHostSelectors }
  } catch {
    return null
  }
}

export async function pickLocalPosixWorktree(
  worktrees: readonly RawOrcaWorktree[],
  opts: { cwd?: string; preferCwd?: boolean; folder?: boolean },
): Promise<{ selector: string; fallback: boolean; path?: string; displayName?: string } | null> {
  const localPosix = worktrees.filter(
    (w) => w.path.startsWith('/') && (w.hostId === undefined || w.hostId === 'local'),
  )
  if (localPosix.length === 0) return null
  if (opts.cwd && opts.preferCwd) {
    const target = await safePosixRealPath(opts.cwd)
    let best: { wt: RawOrcaWorktree; len: number } | undefined
    for (const w of localPosix) {
      const wp = await safePosixRealPath(w.path)
      if (target === wp || (!opts.folder && target.startsWith(`${wp}${sep}`))) {
        if (!best || wp.length > best.len) best = { wt: w, len: wp.length }
      }
    }
    if (best) {
      return {
        selector: `id:${best.wt.id}`,
        fallback: false,
        path: best.wt.path,
        ...(best.wt.displayName ? { displayName: best.wt.displayName } : {}),
      }
    }
  }
  let newest: RawOrcaWorktree | undefined
  for (const w of localPosix) {
    if (!newest || w.lastActivityAt > newest.lastActivityAt) newest = w
  }
  return newest
    ? {
        selector: `id:${newest.id}`,
        fallback: Boolean(opts.cwd && opts.preferCwd),
        path: newest.path,
        ...(newest.displayName ? { displayName: newest.displayName } : {}),
      }
    : null
}

function isSafeOrcaEnvId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !value.startsWith('-') && !/[\0\r\n]/.test(value)
}

function matchOmittedWslEnv(
  omitted: readonly { hostId?: unknown; selector?: unknown }[],
  distro: string,
): string | undefined {
  const wanted = `wsl:${distro.toLowerCase()}`
  for (const entry of omitted) {
    if (typeof entry.hostId !== 'string' || !entry.hostId.toLowerCase().startsWith('runtime:')) continue
    const encoded = entry.hostId.slice('runtime:'.length)
    try {
      const decoded = decodeURIComponent(encoded)
      if (isSafeOrcaEnvId(decoded) && decoded.toLowerCase() === wanted) return decoded
    } catch {}
  }
  return undefined
}

async function findWslEnvironment(
  orca: string,
  distro: string,
  exec: DesktopDeps['exec'],
): Promise<string | undefined> {
  try {
    const r = await exec(orca, ['environment', 'list', '--json'])
    if (r.code !== 0) return undefined
    const parsed = JSON.parse(r.stdout) as { ok?: unknown; result?: { environments?: unknown } }
    if (parsed?.ok !== true || !Array.isArray(parsed.result?.environments)) return undefined
    const target = distro.toLowerCase()
    for (const item of parsed.result.environments) {
      if (!item || typeof item !== 'object') continue
      const o = item as { id?: unknown; orcadDeployment?: { kind?: unknown; distro?: unknown } }
      if (!isSafeOrcaEnvId(o.id)) continue
      if (
        (o.orcadDeployment?.kind === 'wsl' &&
          typeof o.orcadDeployment.distro === 'string' &&
          o.orcadDeployment.distro.toLowerCase() === target) ||
        o.id.toLowerCase() === `wsl:${target}`
      ) {
        return o.id
      }
    }
    return undefined
  } catch {
    return undefined
  }
}

export async function resolveOrcaWslWorktree(
  orca: string,
  exec: DesktopDeps['exec'],
  opts: { wslDistro?: string; cwd?: string; preferCwd?: boolean; exact?: boolean; folder?: boolean },
): Promise<ResolvedOrcaWslWorktree | null> {
  try {
    const r = await exec(orca, ['worktree', 'list', '--json'])
    if (r.code !== 0) return null
    const parsed = parseOrcaWorktreeList(r.stdout)
    if (!parsed) return null
    const directPosix = await pickLocalPosixWorktree(parsed.worktrees, opts)
    if (directPosix && !directPosix.fallback) return { ...directPosix, posix: true }
    const posixFallback = directPosix && !opts.exact ? { ...directPosix, posix: true } : null
    if (!opts.wslDistro) return posixFallback
    const prefixes = [`\\\\wsl.localhost\\${opts.wslDistro}\\`, `\\\\wsl$\\${opts.wslDistro}\\`].map((p) =>
      p.toLowerCase(),
    )
    let bestUnc: RawOrcaWorktree | undefined
    let holds: { wt: RawOrcaWorktree; at: string } | undefined
    for (const w of parsed.worktrees) {
      const prefix = prefixes.find((p) => w.path.toLowerCase().startsWith(p))
      if (!prefix) continue
      const at = `/${w.path.slice(prefix.length).replaceAll('\\', '/').replace(/\/+$/, '')}`
      if (
        opts.preferCwd &&
        (opts.cwd === at || (!opts.folder && opts.cwd?.startsWith(`${at}/`))) &&
        at.length > (holds?.at.length ?? 0)
      )
        holds = { wt: w, at }
      if (!bestUnc || w.lastActivityAt > bestUnc.lastActivityAt) bestUnc = w
    }
    if (holds) return { selector: `id:${holds.wt.id}`, fallback: false, posix: false, path: holds.at }
    if (posixFallback) return posixFallback
    if (bestUnc && !opts.exact) {
      return {
        selector: `id:${bestUnc.id}`,
        fallback: Boolean(opts.cwd && opts.preferCwd),
        posix: false,
      }
    }
    const envId =
      matchOmittedWslEnv(parsed.omittedHostSelectors, opts.wslDistro) ??
      (await findWslEnvironment(orca, opts.wslDistro, exec))
    if (!envId) return null
    const envRes = await exec(orca, ['worktree', 'list', '--environment', envId, '--json'])
    if (envRes.code !== 0) return null
    const envParsed = parseOrcaWorktreeList(envRes.stdout)
    if (!envParsed) return null
    const envPosix = await pickLocalPosixWorktree(envParsed.worktrees, opts)
    return envPosix && !(opts.exact && envPosix.fallback)
      ? { ...envPosix, environment: envId, posix: true }
      : null
  } catch {
    return null
  }
}
