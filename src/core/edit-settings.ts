// WHY: ADR-0033. Never read the settings file. Programs run through `DesktopDeps.exec`, so tests start none.
import { access, constants, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import type { Runtime } from '../runtime.ts'
import type { FamilyDef } from '../types.ts'
import { EDITORS, type EditorChoice } from './config.ts'
import { depsFor } from './desktop-app.ts'
import { UserError } from './errors.ts'
import { lstatOrNull } from './fs-safe.ts'
import { which } from './launch.ts'

export interface EditSettingsResult {
  schemaVersion: 1
  ref: string
  family: string
  file: string
  path: string
  target?: string
  sharedWith: string[]
  opened: boolean
  command?: string[]
  editor?: EditorChoice
}

export const EDITOR_APPS: Record<
  Exclude<EditorChoice, 'system'>,
  {
    title: string
    app: string
    command: string
    bundled: string
    args?: (file: string) => string[]
  }
> = {
  cursor: {
    title: 'Cursor',
    app: 'Cursor',
    command: 'cursor',
    bundled: 'Contents/Resources/app/bin/cursor',
    // WHY: Cursor 3.x opens a lone file in its Agent Window and shows nothing of it.
    args: (file) => ['--classic', dirname(file), file],
  },
  vscode: {
    title: 'VS Code',
    app: 'Visual Studio Code',
    command: 'code',
    bundled: 'Contents/Resources/app/bin/code',
  },
  windsurf: {
    title: 'Windsurf',
    app: 'Windsurf',
    command: 'windsurf',
    bundled: 'Contents/Resources/app/bin/windsurf',
  },
  zed: { title: 'Zed', app: 'Zed', command: 'zed', bundled: 'Contents/MacOS/cli' },
}

export const isEditor = (v: unknown): v is EditorChoice =>
  typeof v === 'string' && (EDITORS as readonly string[]).includes(v)

export function hostSettingsFile(def: Pick<FamilyDef, 'settingsFile'> | undefined): string | undefined {
  const f = def?.settingsFile
  if (typeof f !== 'string' || !f || isAbsolute(f) || f.split(/[\\/]/).includes('..')) return undefined
  return f
}

async function realOrNull(path: string): Promise<string | null> {
  try {
    return await realpath(path)
  } catch {
    return null
  }
}

export async function editSettings(
  rt: Runtime,
  ref: string,
  opts: { open?: boolean; editor?: EditorChoice } = {},
): Promise<EditSettingsResult> {
  if (opts.editor !== undefined && !isEditor(opts.editor))
    throw new UserError(`the editor must be one of ${EDITORS.join(', ')}`, { code: 'bad-editor' })
  const account = await rt.resolve(ref)
  const def = rt.families.get(account.family)
  const file = hostSettingsFile(def)
  if (!file)
    throw new UserError(
      `${account.ref}: ${def?.title ?? account.family} names no settings file; its folder is ${account.dir}`,
      { code: 'no-settings-file' },
    )
  const path = join(account.dir, file)
  const real = await realOrNull(path)
  if (!real) {
    const link = await lstatOrNull(path)
    throw new UserError(
      link?.isSymbolicLink()
        ? `${path} links to a file that is not there; run \`sideby doctor ${account.ref}\` to see what it should point to`
        : `${account.ref} has no ${file} yet (${path}); \`sideby doctor ${account.ref} --fix\` links the main account's when they share it, or create the file in your editor`,
      { code: 'settings-missing' },
    )
  }
  const sharedWith: string[] = []
  for (const other of await rt.accounts()) {
    if (other.family !== account.family || other.ref === account.ref) continue
    if ((await realOrNull(join(other.dir, file))) === real) sharedWith.push(other.ref)
  }
  const base = {
    schemaVersion: 1 as const,
    ref: account.ref,
    family: account.family,
    file,
    path,
    ...(real !== path && (await lstatOrNull(path))?.isSymbolicLink() ? { target: real } : {}),
    sharedWith,
  }
  if (opts.open === false) return { ...base, opened: false }
  const configured = rt.config.editor
  const editor = opts.editor ?? (isEditor(configured) ? configured : 'system')
  const command = await openWithEditor(rt, real, editor)
  const fellBack = command[0] === 'xdg-open' || command[0]?.endsWith('/cmd.exe')
  return { ...base, opened: true, command, editor: fellBack ? 'system' : editor }
}

const executable = (path: string) =>
  access(path, constants.X_OK).then(
    () => true,
    () => false,
  )

export async function openWithEditor(rt: Runtime, file: string, editor: EditorChoice): Promise<string[]> {
  if (editor === 'system') return openWithDefault(rt, file)
  const e = EDITOR_APPS[editor]
  const deps = depsFor(rt)
  const tries: string[] = []
  if (deps.platform === 'darwin')
    for (const dir of deps.appDirs) {
      const cli = join(dir, `${e.app}.app`, e.bundled)
      if (await executable(cli)) tries.push(cli)
    }
  const onPath = await which(e.command, rt.env)
  if (onPath && !tries.includes(onPath)) tries.push(onPath)
  const cliArgs = e.args ? e.args(file) : [file]
  for (const cmd of tries) if ((await deps.exec(cmd, cliArgs)).code === 0) return [cmd, ...cliArgs]
  if (deps.platform === 'darwin') {
    const args = ['-a', e.app, file]
    if ((await deps.exec('/usr/bin/open', args)).code === 0) return ['/usr/bin/open', ...args]
    throw new UserError(
      `${e.title} could not open the file; install ${e.title}, choose another editor (\`sideby config set editor system\`), or open ${file} yourself`,
      { code: 'open-failed' },
    )
  }
  return openWithDefault(rt, file)
}

export async function openWithDefault(
  rt: Runtime,
  file: string,
  opts: { text?: boolean } = {},
): Promise<string[]> {
  const deps = depsFor(rt)
  const text = opts.text !== false
  const yourself = text ? `open ${file} in your editor yourself` : `open ${file} in your browser yourself`
  if (deps.platform === 'darwin') {
    const args = text ? ['-t', file] : [file]
    const r = await deps.exec('/usr/bin/open', args)
    if (r.code !== 0)
      throw new UserError(`macOS could not open the file; ${yourself}`, { code: 'open-failed' })
    return ['/usr/bin/open', ...args]
  }
  if (deps.platform === 'linux' && deps.wslMount) {
    const w = await deps.exec('wslpath', ['-w', file])
    const win = w.stdout.trim()
    if (w.code !== 0 || !win)
      throw new UserError(`wslpath could not name the file for Windows; ${yourself}`, { code: 'open-failed' })
    if (/[&|<>^%"]/.test(win))
      throw new UserError(`the path has a character cmd.exe reads itself; ${yourself}`, {
        code: 'open-failed',
      })
    const cmd = `${deps.wslMount}/c/Windows/System32/cmd.exe`
    const args = ['/c', 'start', '', win]
    const r = await deps.exec(cmd, args)
    if (r.code !== 0)
      throw new UserError(`Windows could not open the file; ${yourself}`, { code: 'open-failed' })
    return [cmd, ...args]
  }
  if (deps.platform === 'linux') {
    const r = await deps.exec('xdg-open', [file])
    if (r.code !== 0)
      throw new UserError(`xdg-open could not open the file; install xdg-utils, or ${yourself}`, {
        code: 'open-failed',
      })
    return ['xdg-open', file]
  }
  throw new UserError(`sideby cannot open files on ${deps.platform} yet; ${yourself}`, {
    code: 'open-failed',
  })
}
