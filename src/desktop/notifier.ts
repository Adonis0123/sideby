// The small macOS app that sends sideby's notifications, so that a click opens the Panel and not Script Editor
// (ADR-0176). It lives in sideby's own state directory and is made on this computer with what macOS ships.
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ownedFolder, readSmallFile, writeFileAtomic } from '../core/fs-safe.ts'
import { takeFileLock } from '../core/lock.ts'
import type { Env } from '../types.ts'
import { defaultRunner, type LauncherSpec, LSREGISTER, launcherScript, type Runner } from './app.ts'
import { encodeIcns, ICONSET, iconPng } from './icon.ts'

const BUNDLE_ID = 'dev.sideby.notifier'
/** ADR-0176: raise the number when the app itself changes, so that one from an older sideby is built again. */
const BUILD = 'sideby-notifier-1'
const OPEN_PANEL = 'open-panel'

// WHY: a click starts the app again without arguments (ADR-0176); the delay lets macOS take the notification first.
const SCRIPT = `ObjC.import('Foundation');
function run() {
  var app = Application.currentApplication();
  app.includeStandardAdditions = true;
  var args = ObjC.deepUnwrap($.NSProcessInfo.processInfo.arguments);
  var i = args.indexOf('--notify');
  if (i >= 0) {
    app.displayNotification(args[i + 2], { withTitle: args[i + 1] });
    delay(1);
    return;
  }
  var script = $.NSBundle.mainBundle.bundlePath.stringByDeletingLastPathComponent.js + '/${OPEN_PANEL}';
  app.doShellScript("/bin/sh '" + script.replace(/'/g, "'\\\\''") + "' >/dev/null 2>&1 &");
}
`

async function isCurrent(app: string): Promise<boolean> {
  const info = await readSmallFile(join(app, 'Contents', 'Info.plist'), 64 * 1024).catch(() => undefined)
  return info?.includes(`<string>${BUILD}</string>`) === true
}

async function builtApp(dir: string, run: Runner): Promise<string | null> {
  const app = join(dir, 'sideby.app')
  if (await isCurrent(app)) return app
  // WHY: several Accounts can need their first reminder at once, each from a process of its own.
  const release = await takeFileLock(join(dir, 'build.lock'), {
    staleMs: 30_000,
    beatMs: 5000,
    wait: { timeoutMs: 10_000, pollMs: 100 },
  })
  if (!release) return null
  try {
    return (await isCurrent(app)) ? app : await build(dir, app, run)
  } finally {
    await release()
  }
}

async function build(dir: string, app: string, run: Runner): Promise<string | null> {
  const tmp = await mkdtemp(join(dir, '.build-'))
  try {
    const made = join(tmp, 'sideby.app')
    const plist = join(made, 'Contents', 'Info.plist')
    const resources = join(made, 'Contents', 'Resources')
    const edit = (...args: string[]) => run('/usr/bin/plutil', [...args, plist])
    if (!(await run('/usr/bin/osacompile', ['-l', 'JavaScript', '-o', made, '-e', SCRIPT]))) return null
    if (!(await edit('-replace', 'CFBundleIdentifier', '-string', BUNDLE_ID))) return null
    if (!(await edit('-replace', 'LSUIElement', '-bool', 'true'))) return null
    if (!(await edit('-replace', 'SidebyInstalledBy', '-string', BUILD))) return null
    // WHY: the icon name points into Assets.car, which wins over the .icns file.
    await edit('-remove', 'CFBundleIconName')
    await rm(join(resources, 'Assets.car'), { force: true })
    const icons = new Map(ICONSET.map(({ name, size }) => [name, iconPng(size)]))
    await writeFile(join(resources, 'applet.icns'), encodeIcns(icons))
    if (!(await run('/usr/bin/codesign', ['--force', '--sign', '-', made]))) return null
    await rm(app, { recursive: true, force: true })
    await rename(made, app)
    await run(LSREGISTER, ['-f', app])
    return app
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

export interface PanelNotification {
  env: Env
  stateDir: string
  title: string
  body: string
  run?: Runner
  /** The user's own home directory; another HOME gets no app (ADR-0176). */
  realHome?: string
}

/** ADR-0176: shows a notification whose click opens the Panel; false when this computer could not. */
export async function notifyFromApp(o: PanelNotification): Promise<boolean> {
  const run = o.run ?? defaultRunner
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const xdg: LauncherSpec['xdg'] = {}
  for (const k of ['XDG_CONFIG_HOME', 'XDG_STATE_HOME'] as const) {
    const v = o.env[k]
    if (v && isAbsolute(v)) xdg[k] = v
  }
  try {
    if (o.env.HOME !== (o.realHome ?? userInfo().homedir)) return false
    const dir = (await ownedFolder(o.stateDir, ['notifier'], { create: true }))!
    const app = await builtApp(dir, run)
    if (!app) return false
    const script = launcherScript({
      node: process.execPath,
      entry: fileURLToPath(new URL(`../cli/main.${ext}`, import.meta.url)),
      platform: 'darwin',
      xdg,
      writtenBy: 'a sideby notification, which runs it when clicked',
      retry: 'Run sideby ui in a terminal.',
    })
    await writeFileAtomic(join(dir, OPEN_PANEL), script, 0o600)
    // WHY: -n, because an app still showing one notification would drop the arguments of the next.
    return await run('/usr/bin/open', ['-n', '-g', app, '--args', '--notify', o.title, o.body])
  } catch {
    return false
  }
}
